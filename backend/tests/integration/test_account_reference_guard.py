"""Hard-deleting an Account row never removes content that outlives it (#2363)."""

from uuid import UUID, uuid4

import pytest
from sqlalchemy import delete, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from eimir.authorization import PrivacyClass
from eimir.identity.models import Account, DeviceSession
from eimir.profiles.models import PartnerNickname, PartnerNicknamePayload
from eimir.relationship import service as relationship
from eimir.relationship.models import Membership, Space
from eimir.wishes.models import Wish, WishPayload
from tests.conftest import make_account, make_space, requires_database, sign_in
from tests.support.account_references import (
    CASCADING_ACCOUNT_REFERENCES,
    NULLED_ACCOUNT_REFERENCES,
    RESTRICTED_ACCOUNT_REFERENCES,
)

pytestmark = [pytest.mark.integration, requires_database]

_REFERENCES = text(
    """
    SELECT con.conrelid::regclass::text, a.attname::text, con.confdeltype::text
    FROM pg_constraint con
    JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = ANY(con.conkey)
    WHERE con.contype = 'f' AND con.confrelid = 'accounts'::regclass
      AND con.conrelid::regclass::text <> 'privacy_probes'
    """
)


def test_every_account_reference_has_its_reviewed_delete_rule(session: Session) -> None:
    actual = {(table, column): rule for table, column, rule in session.execute(_REFERENCES)}
    reviewed = {
        **dict.fromkeys(RESTRICTED_ACCOUNT_REFERENCES, "r"),
        **dict.fromkeys(CASCADING_ACCOUNT_REFERENCES, "c"),
        **dict.fromkeys(NULLED_ACCOUNT_REFERENCES, "n"),
    }
    present = {key: rule for key, rule in reviewed.items() if key in actual}
    # A plugin's own migration chain adds tables only where it is loaded; the
    # manifest and the Core schema fingerprint guard which tables must exist.
    unknown = {key: rule for key, rule in actual.items() if key not in reviewed}
    assert unknown == {}
    assert present == actual
    assert actual.keys() >= RESTRICTED_ACCOUNT_REFERENCES


def _couple(session: Session) -> tuple[Account, Account, Space]:
    anna = make_account(session, "Anna")
    ben = make_account(session, "Ben")
    space = make_space(session, anna)
    relationship.add_member(session, space.id, ben)
    return anna, ben, space


def _add_wish(session: Session, space_id: UUID, owner_id: UUID) -> None:
    session.add(
        Wish(
            space_id=space_id,
            owner_id=owner_id,
            privacy_class=PrivacyClass.SPACE_SHARED.value,
            payload=WishPayload(title="Lake"),
            series_id=uuid4(),
        )
    )


def _assert_refused(session: Session, account: Account) -> None:
    account_id = account.id
    with pytest.raises(IntegrityError), session.begin_nested():
        session.execute(delete(Account).where(Account.id == account_id))
    assert session.scalar(select(Account.id).where(Account.id == account_id)) == account_id


def test_shared_content_refuses_the_author(session: Session) -> None:
    anna, _, space = _couple(session)
    _add_wish(session, space.id, anna.id)
    session.execute(delete(Membership).where(Membership.account_id == anna.id))
    session.flush()

    _assert_refused(session, anna)


def test_membership_history_refuses_the_member(session: Session) -> None:
    anna, _, _ = _couple(session)
    _assert_refused(session, anna)


def test_partner_owned_nickname_refuses_its_subject(session: Session) -> None:
    anna, ben, space = _couple(session)
    session.add(
        PartnerNickname(
            space_id=space.id,
            owner_id=ben.id,
            account_id=anna.id,
            privacy_class=PrivacyClass.OWNER_ONLY.value,
            payload=PartnerNicknamePayload(nickname="Sternchen"),
        )
    )
    session.execute(delete(Membership).where(Membership.account_id == anna.id))
    session.flush()

    _assert_refused(session, anna)


def test_personal_rows_still_go_with_an_unreferenced_account(session: Session) -> None:
    anna = make_account(session, "Anna")
    sign_in(session, anna)
    anna_id = anna.id

    session.execute(delete(Account).where(Account.id == anna_id))

    assert (
        session.scalar(select(DeviceSession.id).where(DeviceSession.account_id == anna_id)) is None
    )


def test_whole_space_deletion_still_removes_restricted_content(session: Session) -> None:
    anna, ben, space = _couple(session)
    space_id, anna_id = space.id, anna.id
    _add_wish(session, space_id, anna_id)
    session.flush()

    session.execute(delete(Space).where(Space.id == space_id))
    session.execute(delete(Account).where(Account.id == anna_id))

    assert session.scalar(select(Wish.id).where(Wish.space_id == space_id)) is None
    assert session.scalar(select(Account.id).where(Account.id == ben.id)) is not None
