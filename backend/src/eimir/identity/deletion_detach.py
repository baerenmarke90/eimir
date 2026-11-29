"""Detach retained shared content from a deleted Account (#2389).

Shared content stays with the remaining partner, but it must not keep the deleted
Account's row or id. Each Space therefore gets one anonymous former member that takes
over every retained reference. It has no credentials, no personal data, an ended
Membership, and nothing that links it to the deleted Account: a random id and no
timestamp of the deletion.

Authorization does not change. The former member cannot act, and the partner gains no
author rights because the content is not transferred to them.
"""

from __future__ import annotations

from datetime import UTC, datetime
from uuid import UUID, uuid4

from sqlalchemy import Exists, exists, select, text
from sqlalchemy.orm import Session

from eimir.attachments.models import Attachment
from eimir.authorization import PrivacyClass
from eimir.identity.deletion import DELETED_ACCOUNT_DISPLAY_NAME, DeletionNotAcceptedError
from eimir.identity.deletion_models import AccountDeletion, AccountDeletionStatus
from eimir.identity.models import Account
from eimir.media import build_account_storage_key, get_media_store
from eimir.relationship.models import Membership, MembershipStatus
from eimir.relationship.service import lock_space

FORMER_MEMBER_AT = datetime(2000, 1, 1, tzinfo=UTC)
"""Every timestamp of an anonymous former member. A real one would link it to the
deletion journal; this fixed value also identifies the row."""


class DetachError(RuntimeError):
    """Retained content could not be detached without exposing or losing data."""


_REFERENCES = text(
    """
    SELECT con.conrelid::regclass::text, quote_ident(a.attname)
    FROM pg_constraint con
    JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = ANY(con.conkey)
    WHERE con.contype = 'f' AND con.confrelid = 'accounts'::regclass
      AND EXISTS (
          SELECT 1 FROM pg_attribute s
          WHERE s.attrelid = con.conrelid AND s.attname = 'space_id' AND NOT s.attisdropped
      )
    ORDER BY 1, 2
    """
)


def is_former_member() -> Exists:
    """SQL condition on ``Account``: the row is an anonymous former member."""
    return exists().where(
        AccountDeletion.account_id == Account.id,
        AccountDeletion.accepted_at == FORMER_MEMBER_AT,
    )


def _create_former_member(session: Session) -> UUID:
    # A random id: the usual time-ordered one would reveal when it was created.
    account = Account(
        id=uuid4(),
        display_name=DELETED_ACCOUNT_DISPLAY_NAME,
        disabled_at=FORMER_MEMBER_AT,
        created_at=FORMER_MEMBER_AT,
        updated_at=FORMER_MEMBER_AT,
    )
    session.add(account)
    session.flush()
    session.add(
        AccountDeletion(
            account_id=account.id,
            status=AccountDeletionStatus.COMPLETED.value,
            accepted_at=FORMER_MEMBER_AT,
            completed_at=FORMER_MEMBER_AT,
            created_at=FORMER_MEMBER_AT,
            updated_at=FORMER_MEMBER_AT,
        )
    )
    session.flush()
    return account.id


def _remove_stray_account_media(session: Session, account_id: UUID, space_id: UUID) -> None:
    """Delete bytes an interrupted adoption left under the Account prefix.

    After the detach nothing would know that prefix any more. The authoritative object
    of Space media lives under the Space prefix and is not touched.
    """
    attachments = session.scalars(
        select(Attachment).where(Attachment.owner_id == account_id, Attachment.space_id == space_id)
    ).all()
    store = get_media_store()
    for attachment in attachments:
        variants = ["original", *(["thumbnail"] if attachment.has_thumbnail else [])]
        for variant in variants:
            store.delete(build_account_storage_key(account_id, attachment.id, variant))


def _detach_space(session: Session, account_id: UUID, space_id: UUID) -> None:
    lock_space(session, space_id)
    membership = session.scalar(
        select(Membership)
        .where(Membership.space_id == space_id, Membership.account_id == account_id)
        .with_for_update()
    )
    if membership is None or membership.status == MembershipStatus.ACTIVE.value:
        raise DetachError("Only an ended Membership can be detached.")
    _remove_stray_account_media(session, account_id, space_id)
    session.flush()
    former_member = _create_former_member(session)
    for table, column in session.execute(_REFERENCES).all():
        # Identifiers come quoted from the catalog. Plain SQL, so neither versions nor
        # modification times change.
        session.execute(
            text(
                f"UPDATE {table} SET {column} = :former"
                f" WHERE {column} = :account AND space_id = :space"
            ),
            {"former": former_member, "account": account_id, "space": space_id},
        )
    # The one reference without its own space_id.
    for column in ("created_by", "completed_by"):
        session.execute(
            text(
                f"UPDATE collection_items SET {column} = :former FROM collections c"
                f" WHERE c.id = collection_items.collection_id AND c.space_id = :space"
                f"   AND collection_items.{column} = :account"
            ),
            {"former": former_member, "account": account_id, "space": space_id},
        )
    # Outbox rows outlive their processing and name the Space: left alone, they would
    # resolve the former member to the deleted Account.
    session.execute(
        text(
            "UPDATE outbox_events SET"
            " actor_id = CASE WHEN actor_id = :account THEN :former ELSE actor_id END,"
            " subject_id = CASE WHEN subject_id = :account THEN :former ELSE subject_id END,"
            " payload = replace(payload::text, CAST(:account AS text),"
            "                   CAST(:former AS text))::jsonb"
            " WHERE space_id = :space AND (actor_id = :account OR subject_id = :account"
            "   OR payload::text LIKE '%' || CAST(:account AS text) || '%')"
        ),
        {"former": former_member, "account": account_id, "space": space_id},
    )
    # Configuration authority never passes to a former member.
    session.execute(
        text(
            "UPDATE spaces SET configuration_manager_account_id = NULL"
            " WHERE id = :space AND configuration_manager_account_id = :account"
        ),
        {"account": account_id, "space": space_id},
    )
    # The day stays: Space retention needs it. The instant would equal the journal entry.
    session.execute(
        text(
            "UPDATE memberships SET ended_at = date_trunc('day', ended_at, 'UTC'),"
            " updated_at = :at WHERE space_id = :space AND account_id = :former"
        ),
        {"at": FORMER_MEMBER_AT, "space": space_id, "former": former_member},
    )
    session.expire_all()


def _owns_private_rows(session: Session, account_id: UUID) -> bool:
    """Private content must be gone before; it may never reach a shared identity."""
    tables = session.execute(
        text(
            "SELECT c.oid::regclass::text FROM pg_class c"
            " JOIN pg_attribute o ON o.attrelid = c.oid AND o.attname = 'owner_id'"
            " JOIN pg_attribute p ON p.attrelid = c.oid AND p.attname = 'privacy_class'"
            " WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace"
            "   AND NOT o.attisdropped AND NOT p.attisdropped"
            # An attachment row is always private; its parent decides (media cleanup).
            "   AND c.relname <> 'attachments'"
        )
    ).scalars()
    return any(
        session.scalar(
            text(
                f"SELECT EXISTS (SELECT 1 FROM {table}"
                " WHERE owner_id = :account AND privacy_class = :private)"
            ),
            {"account": account_id, "private": PrivacyClass.OWNER_ONLY.value},
        )
        for table in tables.all()
    )


def forget_finished_jobs(session: Session, account_id: UUID) -> None:
    """Delete finished queue rows that still name a removed Account.

    The queue keeps finished jobs. Open ones stay: they revalidate and end as a no-op.
    """
    session.execute(
        text(
            "DELETE FROM jobs WHERE status IN ('SUCCEEDED', 'FAILED')"
            " AND payload::text LIKE '%' || CAST(:account AS text) || '%'"
        ),
        {"account": account_id},
    )


def detach_retained_content(session: Session, account_id: UUID) -> None:
    """Move every retained reference of one deleted Account to anonymous former members.

    Runs after core, media and async cleanup. Repeating it finds nothing left to move.
    """
    account = session.scalar(select(Account).where(Account.id == account_id).with_for_update())
    if account is None:
        return
    deletion = session.get(AccountDeletion, account_id)
    if deletion is None or account.disabled_at is None:
        raise DeletionNotAcceptedError("Detaching requires a committed deletion tombstone.")
    space_ids = session.scalars(
        select(Membership.space_id)
        .where(Membership.account_id == account_id)
        .order_by(Membership.space_id)
    ).all()
    if not space_ids:
        return
    if _owns_private_rows(session, account_id):
        raise DetachError("Private content is left; it must not become shared attribution.")
    for space_id in space_ids:
        _detach_space(session, account_id, space_id)
    session.flush()
