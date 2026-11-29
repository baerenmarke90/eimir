"""Shared content survives its author without the author's Account (#2389)."""

from datetime import timedelta
from uuid import UUID, uuid4

import pytest
from sqlalchemy import select, text

from eimir.authorization import AuthorizationContext, PrivacyClass
from eimir.collections.models import (
    Collection,
    CollectionItem,
    CollectionItemPayload,
    CollectionKind,
    CollectionPayload,
)
from eimir.core.clock import now
from eimir.core.errors import ConflictError
from eimir.domain.events import PublicEventPayload
from eimir.identity import deletion_detach, deletion_self_service
from eimir.identity.deletion_detach import FORMER_MEMBER_AT, DetachError
from eimir.identity.deletion_final import purge_final_tombstones
from eimir.identity.deletion_journal import DeletionJournal
from eimir.identity.deletion_lifecycle import (
    DeletionSpaceCleanupError,
    converge_accepted_deletion,
)
from eimir.identity.deletion_models import AccountDeletion, AccountDeletionStatus
from eimir.identity.models import Account
from eimir.jobs import queue
from eimir.jobs.models import Job, JobStatus
from eimir.memories import service as memory_service
from eimir.memories.models import Memory
from eimir.outbox.models import OutboxEvent
from eimir.profiles.models import PartnerNickname, PartnerNicknamePayload
from eimir.relationship import offboarding, retention
from eimir.relationship import service as relationship
from eimir.relationship.models import Membership, MembershipStatus, Space
from eimir.wishes.models import Wish, WishPayload
from tests.conftest import auth, make_account, make_space, requires_database, sign_in

pytestmark = [pytest.mark.integration, requires_database]


@pytest.fixture
def journal(tmp_path, monkeypatch: pytest.MonkeyPatch) -> DeletionJournal:  # type: ignore[no-untyped-def]
    journal = DeletionJournal.initialize(tmp_path / "deletions.journal", instance_id=uuid4())
    monkeypatch.setattr(deletion_self_service, "_configured_journal", lambda: journal)
    return journal


@pytest.fixture
def maker(production_client):  # type: ignore[no-untyped-def]
    return production_client[1]


def _wish(space_id: UUID, owner_id: UUID, title: str = "Lake") -> Wish:
    return Wish(
        space_id=space_id,
        owner_id=owner_id,
        privacy_class=PrivacyClass.SPACE_SHARED.value,
        payload=WishPayload(title=title),
        series_id=uuid4(),
    )


def _couple(maker) -> tuple[UUID, UUID, UUID]:  # type: ignore[no-untyped-def]
    with maker.begin() as session:
        anna, ben = make_account(session, "Anna"), make_account(session, "Ben")
        space = make_space(session, anna)
        relationship.add_member(session, space.id, ben)
        session.add_all([_wish(space.id, anna.id), _wish(space.id, ben.id, "Sea")])
        session.add(
            PartnerNickname(
                space_id=space.id,
                owner_id=ben.id,
                account_id=anna.id,
                privacy_class=PrivacyClass.OWNER_ONLY.value,
                payload=PartnerNicknamePayload(nickname="Star"),
            )
        )
        return anna.id, ben.id, space.id


def _delete(account_id: UUID, journal: DeletionJournal) -> None:
    accepted_at = journal.accept(account_id, accepted_at=now()).accepted_at
    converge_accepted_deletion(account_id, accepted_at=accepted_at)


def _leave(maker, account_id: UUID, space_id: UUID) -> None:  # type: ignore[no-untyped-def]
    with maker.begin() as session:
        offboarding.leave_space(session, session.get(Account, account_id), space_id)


def _exists(maker, model, key: UUID) -> bool:  # type: ignore[no-untyped-def]
    with maker() as session:
        return session.get(model, key) is not None


def _former_members(maker) -> list[UUID]:  # type: ignore[no-untyped-def]
    with maker() as session:
        return list(session.scalars(select(Account.id).where(deletion_detach.is_former_member())))


def test_the_account_goes_and_shared_content_stays_anonymous(maker, journal) -> None:  # type: ignore[no-untyped-def]
    anna, ben, space = _couple(maker)
    with maker() as session:
        before = {
            row.id: (row.version, row.updated_at) for row in session.scalars(select(Wish)).all()
        }
    _delete(anna, journal)

    assert purge_final_tombstones(apply=True).removed == 1
    assert not _exists(maker, Account, anna)
    (former,) = _former_members(maker)
    with maker() as session:
        wishes = session.scalars(select(Wish)).all()
        assert {wish.owner_id for wish in wishes} == {former, ben}
        assert {wish.payload.title for wish in wishes} == {"Lake", "Sea"}
        # Neither order nor history of the content reveals the deletion.
        assert {row.id: (row.version, row.updated_at) for row in wishes} == before
        # The partner's private nickname stays theirs.
        nickname = session.scalar(select(PartnerNickname))
        assert (nickname.owner_id, nickname.account_id) == (ben, former)
        assert nickname.payload.nickname == "Star"
        assert session.get(Space, space).configuration_manager_account_id is None


def test_no_row_anywhere_still_carries_the_account(maker, journal) -> None:  # type: ignore[no-untyped-def]
    anna, ben, space = _couple(maker)
    payload = {"account_id": str(anna)}
    with maker.begin() as session:
        # List items reach their Space only through the list.
        shared_list = Collection(
            space_id=space,
            owner_id=ben,
            privacy_class=PrivacyClass.SPACE_SHARED.value,
            kind=CollectionKind.GENERIC.value,
            payload=CollectionPayload(title="Packing"),
        )
        session.add(shared_list)
        session.flush()
        item = CollectionItem(
            collection_id=shared_list.id,
            created_by=anna,
            completed=True,
            completed_by=anna,
            completed_at=now(),
            position=0,
            payload=CollectionItemPayload(title="Tent"),
        )
        session.add(item)
        session.flush()
        item_id = item.id
        for actor, subject in ((anna, uuid4()), (ben, anna)):
            session.add(
                OutboxEvent(
                    event_type="TEST",
                    space_id=space,
                    actor_id=actor,
                    subject_type="TEST",
                    subject_id=subject,
                    payload=PublicEventPayload(recipient_id=anna),
                    processed_at=now(),
                )
            )
        for status in (JobStatus.SUCCEEDED, JobStatus.FAILED):
            queue.enqueue(session, "test", payload).status = status.value
        # Neither other people's history nor open work is touched.
        kept = queue.enqueue(session, "test", {"account_id": str(ben)})
        kept.status = JobStatus.SUCCEEDED.value
        open_job = queue.enqueue(session, "test", payload)
        session.flush()
        kept_id, open_id = kept.id, open_job.id
    _delete(anna, journal)
    purge_final_tombstones(apply=True)

    with maker() as session:
        columns = session.execute(
            text(
                "SELECT c.oid::regclass::text, quote_ident(a.attname) FROM pg_class c"
                " JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0"
                " WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace"
                "   AND NOT a.attisdropped"
            )
        ).all()
        left = [
            f"{table}.{column}"
            for table, column in columns
            if session.scalar(
                text(f"SELECT EXISTS (SELECT 1 FROM {table} WHERE {column}::text LIKE :id)"),
                {"id": f"%{anna}%"},
            )
        ]
        assert left == ["jobs.payload"]
        # Only the open job: neither a succeeded nor a failed one is left.
        named = session.scalars(select(Job).where(Job.kind == "test", Job.id != kept_id)).all()
        assert [job.id for job in named] == [open_id]
        assert session.get(Job, kept_id) is not None
        assert session.get(Job, open_id) is not None
        events = session.scalars(select(OutboxEvent).where(OutboxEvent.event_type == "TEST")).all()
        (former,) = _former_members(maker)
        assert {event.actor_id for event in events} == {former, ben}
        assert {event.payload.recipient_id for event in events} == {former}
        kept_item = session.get(CollectionItem, item_id)
        assert (kept_item.created_by, kept_item.completed_by) == (former, former)
        assert kept_item.payload.title == "Tent"

    # The open job has finished by the next run, which then clears the last trace.
    with maker.begin() as session:
        session.get(Job, open_id).status = JobStatus.SUCCEEDED.value
    purge_final_tombstones(apply=True)
    with maker() as session:
        assert session.get(Job, open_id) is None
        assert session.get(Job, kept_id) is not None


def test_nothing_links_the_former_member_to_the_journal(maker, journal) -> None:  # type: ignore[no-untyped-def]
    anna, _, space = _couple(maker)
    _delete(anna, journal)
    (entry,) = journal.read_all()
    (former,) = _former_members(maker)

    with maker() as session:
        account = session.get(Account, former)
        deletion = session.get(AccountDeletion, former)
        membership = session.scalar(select(Membership).where(Membership.account_id == former))
        times = [
            account.created_at,
            account.updated_at,
            account.disabled_at,
            deletion.accepted_at,
            deletion.completed_at,
            deletion.created_at,
            deletion.updated_at,
            membership.updated_at,
        ]
    assert set(times) == {FORMER_MEMBER_AT}
    assert former.version == 4
    assert membership.ended_at == entry.accepted_at.replace(
        hour=0, minute=0, second=0, microsecond=0
    )
    assert membership.space_id == space


def test_two_spaces_get_unlinked_former_members(maker, journal) -> None:  # type: ignore[no-untyped-def]
    anna, _, _ = _couple(maker)
    with maker.begin() as session:
        other = make_space(session, session.get(Account, anna))
        relationship.add_member(session, other.id, make_account(session, "Cleo"))
        session.add(_wish(other.id, anna, "Forest"))
    _delete(anna, journal)

    assert len(_former_members(maker)) == 2
    with maker() as session:
        owners = session.scalars(
            select(Wish.owner_id).where(Wish.owner_id.in_(_former_members(maker)))
        ).all()
    assert len(set(owners)) == 2


def test_repeating_and_restoring_create_no_second_former_member(maker, journal) -> None:  # type: ignore[no-untyped-def]
    anna, _, _ = _couple(maker)
    _delete(anna, journal)
    _delete(anna, journal)
    purge_final_tombstones(apply=True)
    _delete(anna, journal)
    assert len(_former_members(maker)) == 1


def test_a_deletion_completed_earlier_is_detached_by_the_purge(maker, journal, monkeypatch) -> None:  # type: ignore[no-untyped-def]
    from eimir.identity import deletion_lifecycle

    anna, _, _ = _couple(maker)
    with monkeypatch.context() as old:
        old.setattr(deletion_lifecycle, "detach_retained_content", lambda *_: None)
        _delete(anna, journal)
    assert _former_members(maker) == []

    assert purge_final_tombstones(apply=False).removed == 0
    assert _former_members(maker) == []
    assert purge_final_tombstones(apply=True).removed == 1
    assert len(_former_members(maker)) == 1


def test_the_relationship_stays_closed(maker, journal) -> None:  # type: ignore[no-untyped-def]
    anna, _, space = _couple(maker)
    _delete(anna, journal)
    purge_final_tombstones(apply=True)

    with maker.begin() as session:
        newcomer = make_account(session, "Dana")
        with pytest.raises(ConflictError):
            relationship.add_member(session, space, newcomer)


def test_the_partner_gains_no_author_rights(production_client, journal) -> None:  # type: ignore[no-untyped-def]
    client, maker = production_client
    with maker.begin() as session:
        anna, ben = make_account(session, "Anna"), make_account(session, "Ben")
        space = make_space(session, anna)
        relationship.add_member(session, space.id, ben)
        memory = memory_service.create_memory(
            session,
            AuthorizationContext(account_id=anna.id, space_id=space.id),
            title="Ours",
            body="Text",
            happened_on=now().date(),
        )
        token = sign_in(session, ben)
        anna_id, memory_id = anna.id, memory.id
        url = f"/api/v1/spaces/{space.id}/memories/{memory_id}"

    def answers():  # type: ignore[no-untyped-def]
        read = client.get(url, headers=auth(token))
        erased = client.delete(
            url, headers={**auth(token), "If-Match": read.headers.get("etag", "*")}
        )
        body = read.json()
        body.pop("author", None)
        body.pop("authorId")
        return read.status_code, body, erased.status_code

    before = answers()
    _delete(anna_id, journal)
    purge_final_tombstones(apply=True)
    assert answers() == before
    assert before[0] == 200
    assert before[2] in {403, 404}
    author = client.get(url, headers=auth(token)).json()["author"]
    assert author["isFormerMember"] is True
    assert author["displayName"] == ""
    assert _exists(maker, Memory, memory_id)


def test_private_rows_are_never_moved(maker, journal, monkeypatch) -> None:  # type: ignore[no-untyped-def]
    anna, _, _ = _couple(maker)
    monkeypatch.setattr(deletion_detach, "_owns_private_rows", lambda *_: True)
    with pytest.raises(DetachError):
        _delete(anna, journal)
    assert _former_members(maker) == []
    with maker() as session:
        assert session.get(AccountDeletion, anna).status == AccountDeletionStatus.PENDING.value


def test_private_rows_are_detected(session) -> None:  # type: ignore[no-untyped-def]
    anna, ben = make_account(session, "Anna"), make_account(session, "Ben")
    space = make_space(session, anna)
    relationship.add_member(session, space.id, ben)
    session.add(_wish(space.id, anna.id))
    session.flush()
    assert not deletion_detach._owns_private_rows(session, anna.id)
    session.add(
        PartnerNickname(
            space_id=space.id,
            owner_id=anna.id,
            account_id=ben.id,
            privacy_class=PrivacyClass.OWNER_ONLY.value,
            payload=PartnerNicknamePayload(nickname="Moon"),
        )
    )
    session.flush()
    assert deletion_detach._owns_private_rows(session, anna.id)
    assert not deletion_detach._owns_private_rows(session, ben.id)


def test_an_active_account_is_never_detached(session) -> None:  # type: ignore[no-untyped-def]
    anna = make_account(session, "Anna")
    make_space(session, anna)
    with pytest.raises(deletion_detach.DeletionNotAcceptedError):
        deletion_detach.detach_retained_content(session, anna.id)


def test_the_last_member_takes_the_space_along(maker, journal) -> None:  # type: ignore[no-untyped-def]
    with maker.begin() as session:
        anna = make_account(session, "Anna")
        space = make_space(session, anna)
        session.add(_wish(space.id, anna.id))
        anna_id, space_id = anna.id, space.id
    _delete(anna_id, journal)

    assert not _exists(maker, Space, space_id)
    assert _former_members(maker) == []
    with maker() as session:
        assert session.scalars(select(Wish)).all() == []


def test_the_second_deletion_takes_the_space_and_the_former_member(maker, journal) -> None:  # type: ignore[no-untyped-def]
    anna, ben, space = _couple(maker)
    _delete(anna, journal)
    assert _exists(maker, Space, space)
    _delete(ben, journal)

    assert not _exists(maker, Space, space)
    assert _former_members(maker) == []


def test_the_space_goes_when_the_partner_had_left_before(maker, journal) -> None:  # type: ignore[no-untyped-def]
    anna, ben, space = _couple(maker)
    _leave(maker, ben, space)
    _delete(anna, journal)

    assert not _exists(maker, Space, space)
    assert _exists(maker, Account, ben)


def test_leaving_last_keeps_the_thirty_days(maker, journal) -> None:  # type: ignore[no-untyped-def]
    anna, ben, space = _couple(maker)
    accepted_at = journal.accept(anna, accepted_at=now()).accepted_at
    from eimir.identity.deletion import apply_accepted_tombstone

    with maker.begin() as session:
        apply_accepted_tombstone(session, anna, accepted_at=accepted_at)
    # Ben leaves before the worker reaches Anna's deletion.
    _leave(maker, ben, space)
    converge_accepted_deletion(anna, accepted_at=accepted_at)

    assert _exists(maker, Space, space)
    with maker() as session:
        deadline = session.get(Space, space).offboarding_purge_at
    assert deadline > now() + timedelta(days=29)
    with maker.begin() as session:
        retention.purge_due_spaces(session, current_time=deadline)
    assert not _exists(maker, Space, space)
    assert _former_members(maker) == []
    assert _exists(maker, Account, ben)


def test_deleting_after_leaving_keeps_the_thirty_days(maker, journal) -> None:  # type: ignore[no-untyped-def]
    anna, ben, space = _couple(maker)
    _leave(maker, anna, space)
    _leave(maker, ben, space)
    _delete(anna, journal)
    assert _exists(maker, Space, space)


def test_an_active_partner_always_keeps_the_space(maker, journal) -> None:  # type: ignore[no-untyped-def]
    anna, ben, space = _couple(maker)
    _delete(anna, journal)
    with maker() as session:
        active = session.scalars(
            select(Membership.account_id).where(
                Membership.space_id == space,
                Membership.status == MembershipStatus.ACTIVE.value,
            )
        ).all()
        assert active == [ben]
        assert session.get(Space, space).offboarding_purge_at is None
    # The locked re-check refuses it too.
    with maker.begin() as session:
        assert retention.purge_orphaned_by(session, space, account_id=anna, accepted_at=now())
    assert _exists(maker, Space, space)


def test_failing_media_keeps_the_space_for_a_retry(maker, journal, monkeypatch) -> None:  # type: ignore[no-untyped-def]
    with maker.begin() as session:
        anna = make_account(session, "Anna")
        space_id = make_space(session, anna).id
        anna_id = anna.id
    with monkeypatch.context() as broken:
        broken.setattr(retention, "_purge_space_media", lambda *_, **__: (0, 1))
        with pytest.raises(DeletionSpaceCleanupError):
            _delete(anna_id, journal)
    assert _exists(maker, Space, space_id)
    with maker() as session:
        assert session.get(AccountDeletion, anna_id).status != AccountDeletionStatus.COMPLETED.value

    _delete(anna_id, journal)
    assert not _exists(maker, Space, space_id)


def test_server_admin_never_lists_a_former_member(maker, journal) -> None:  # type: ignore[no-untyped-def]
    from eimir.api.v1 import server_admin

    anna, _, _ = _couple(maker)
    _delete(anna, journal)
    with maker() as session:
        for status in ("all", "active", "suspended", "deleted"):
            page = server_admin.list_server_admin_accounts(
                None, session, account_status=status, limit=50, offset=0
            )
            assert {item.id for item in page.items}.isdisjoint(_former_members(maker))
        # Ben plus Anna's own completed row, which the purge has not removed yet.
        overview = server_admin.get_server_admin_overview(None, session)
        assert (overview.account_count, overview.enabled_account_count) == (2, 1)
        assert overview.suspended_account_count == 1
