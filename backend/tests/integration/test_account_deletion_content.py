"""The person decides what happens to shared content when deleting the Account (#2389)."""

import json
from uuid import UUID, uuid4

import pytest
from sqlalchemy import text

from eimir.attachments.binding import MemoryAttachment, PlanFileAttachment
from eimir.attachments.models import Attachment, AttachmentPayload, AttachmentStatus, MediaType
from eimir.authorization import AuthorizationContext, PrivacyClass
from eimir.collections.models import (
    Collection,
    CollectionItem,
    CollectionItemPayload,
    CollectionKind,
    CollectionPayload,
)
from eimir.comments.models import Comment, CommentPayload, CommentTarget
from eimir.core.clock import now
from eimir.domain.events import PublicEventPayload
from eimir.domain.experiences import ExperienceKind
from eimir.identity import deletion_jobs, deletion_self_service
from eimir.identity.deletion import DeletionAcceptanceConflictError, apply_accepted_tombstone
from eimir.identity.deletion_content import erase_shared_content
from eimir.identity.deletion_final import purge_final_tombstones
from eimir.identity.deletion_journal import (
    DeletionJournal,
    DeletionJournalError,
    SharedContentChoice,
)
from eimir.identity.deletion_lifecycle import (
    DeletionMediaCleanupError,
    converge_accepted_deletion,
)
from eimir.identity.deletion_models import AccountDeletion
from eimir.identity.deletion_reconcile import reconcile
from eimir.identity.models import Account
from eimir.memories import service as memory_service
from eimir.memories.models import Memory
from eimir.outbox.models import OutboxEvent
from eimir.people.models import (
    DateRepeat,
    ImportantDate,
    ImportantDatePayload,
    ImportantDateType,
    RelatedPerson,
    RelatedPersonPayload,
)
from eimir.plans.models import Plan, PlanPayload
from eimir.recaps.models import RecapEdition, RecapPayload, RecapSource, RecapSourceKind
from eimir.relationship import service as relationship
from eimir.wishes.models import Wish, WishPayload
from tests.conftest import auth, make_account, make_space, requires_database, sign_in

pytestmark = [pytest.mark.integration, requires_database]

KEEP, OWN, ALL = (
    SharedContentChoice.KEEP,
    SharedContentChoice.OWN,
    SharedContentChoice.ALL_CREATED,
)
SHARED = PrivacyClass.SPACE_SHARED.value


@pytest.fixture
def journal(tmp_path, monkeypatch: pytest.MonkeyPatch) -> DeletionJournal:  # type: ignore[no-untyped-def]
    journal = DeletionJournal.initialize(tmp_path / "deletions.journal", instance_id=uuid4())
    monkeypatch.setattr(deletion_self_service, "_configured_journal", lambda: journal)
    return journal


@pytest.fixture
def maker(production_client):  # type: ignore[no-untyped-def]
    return production_client[1]


def _memory(session, space: UUID, owner: UUID, title: str) -> UUID:  # type: ignore[no-untyped-def]
    return memory_service.create_memory(
        session,
        AuthorizationContext(account_id=owner, space_id=space),
        title=title,
        body="Text",
        happened_on=now().date(),
    ).id


def _unbound_photo(session, space: UUID, owner: UUID) -> UUID:  # type: ignore[no-untyped-def]
    photo = Attachment(
        space_id=space,
        owner_id=owner,
        privacy_class=PrivacyClass.OWNER_ONLY.value,
        status=AttachmentStatus.READY.value,
        media_type=MediaType.IMAGE.value,
        declared_mime_type="image/png",
        declared_size=8,
        mime_type="image/png",
        size=8,
        width=1,
        height=1,
        ready_at=now(),
        payload=AttachmentPayload(original_name="photo.png"),
    )
    session.add(photo)
    session.flush()
    return photo.id


def _photo(session, space: UUID, owner: UUID, memory: UUID, position: int) -> UUID:  # type: ignore[no-untyped-def]
    photo = session.get(Attachment, _unbound_photo(session, space, owner))
    session.add(MemoryAttachment(memory_id=memory, attachment_id=photo.id, position=position))
    session.flush()
    return photo.id


@pytest.fixture
def couple(maker):  # type: ignore[no-untyped-def]
    """Anna and Ben: each owns a memory, a list, a wish and a plan; contributions mix."""
    ids: dict[str, UUID] = {}
    with maker.begin() as session:
        anna, ben = make_account(session, "Anna"), make_account(session, "Ben")
        space = make_space(session, anna)
        relationship.add_member(session, space.id, ben)
        ids |= {"anna": anna.id, "ben": ben.id, "space": space.id}
        for name, owner, other in (("anna", anna, ben), ("ben", ben, anna)):
            memory = _memory(session, space.id, owner.id, f"memory {name}")
            ids[f"memory_{name}"] = memory
            ids[f"photo_{name}"] = _photo(session, space.id, owner.id, memory, 0)
            for author in (owner, other):
                comment = Comment(
                    space_id=space.id,
                    owner_id=author.id,
                    privacy_class=SHARED,
                    target_type=CommentTarget.MEMORY.value,
                    target_id=memory,
                    payload=CommentPayload(body=f"{author.display_name} on {name}"),
                )
                session.add(comment)
                session.flush()
                ids[f"comment_{author.display_name.lower()}_on_{name}"] = comment.id
            shared_list = Collection(
                space_id=space.id,
                owner_id=owner.id,
                privacy_class=SHARED,
                kind=CollectionKind.GENERIC.value,
                payload=CollectionPayload(title=f"list {name}"),
            )
            wish = Wish(
                space_id=space.id,
                owner_id=owner.id,
                privacy_class=SHARED,
                payload=WishPayload(title=f"wish {name}"),
                series_id=uuid4(),
            )
            session.add_all([shared_list, wish])
            session.flush()
            ids |= {f"list_{name}": shared_list.id, f"wish_{name}": wish.id}
            for position, author in enumerate((owner, other)):
                item = CollectionItem(
                    collection_id=shared_list.id,
                    created_by=author.id,
                    position=position,
                    payload=CollectionItemPayload(title="x"),
                )
                session.add(item)
                session.flush()
                ids[f"item_{author.display_name.lower()}_in_{name}"] = item.id
        for name, owner, wish in (("anna", anna, "wish_ben"), ("ben", ben, "wish_anna")):
            plan = Plan(
                space_id=space.id,
                owner_id=owner.id,
                privacy_class=SHARED,
                source_wish_id=ids[wish],
                payload=PlanPayload(title=f"plan {name}"),
            )
            session.add(plan)
            session.flush()
            ids[f"plan_{name}"] = plan.id
        session.add(
            OutboxEvent(
                event_type="TEST",
                space_id=space.id,
                actor_id=ben.id,
                subject_type="TEST",
                subject_id=uuid4(),
                payload=PublicEventPayload(target_id=ids["memory_anna"]),
                processed_at=now(),
            )
        )
    return ids


TABLES = {
    "memory": Memory,
    "photo": Attachment,
    "comment": Comment,
    "list": Collection,
    "wish": Wish,
    "item": CollectionItem,
    "plan": Plan,
}


def _left(maker, ids) -> set[str]:  # type: ignore[no-untyped-def]
    with maker() as session:
        return {
            name
            for name, key in ids.items()
            if (model := TABLES.get(name.split("_")[0])) is not None
            and session.get(model, key) is not None
        }


def _all(ids) -> set[str]:  # type: ignore[no-untyped-def]
    return {name for name in ids if name.split("_")[0] in TABLES}


OWN_GONE = {
    "memory_anna",
    "photo_anna",
    "comment_anna_on_anna",
    "comment_ben_on_anna",
    "comment_anna_on_ben",
    "item_anna_in_anna",
    "item_anna_in_ben",
}
ALL_GONE = OWN_GONE | {"list_anna", "item_ben_in_anna", "wish_anna", "plan_anna"}


def _delete(account_id: UUID, journal: DeletionJournal, choice: SharedContentChoice) -> None:
    entry = journal.accept(account_id, accepted_at=now(), shared_content=choice)
    converge_accepted_deletion(
        account_id, accepted_at=entry.accepted_at, shared_content=entry.shared_content
    )


@pytest.mark.parametrize(
    ("choice", "gone"),
    [(KEEP, set()), (OWN, OWN_GONE), (ALL, ALL_GONE)],
    ids=["keep", "own", "all"],
)
def test_each_choice_removes_exactly_its_content(maker, journal, couple, choice, gone) -> None:  # type: ignore[no-untyped-def]
    assert _left(maker, couple) == _all(couple)
    _delete(couple["anna"], journal, choice)
    assert _left(maker, couple) == _all(couple) - gone
    assert purge_final_tombstones(apply=True).removed == 1
    assert _left(maker, couple) == _all(couple) - gone
    with maker() as session:
        assert session.get(Account, couple["anna"]) is None


@pytest.mark.parametrize("choice", [OWN, ALL])
def test_nothing_names_erased_content_any_more(maker, journal, couple, choice) -> None:  # type: ignore[no-untyped-def]
    gone = OWN_GONE if choice is OWN else ALL_GONE
    with maker() as session:
        assert session.scalar(text("SELECT count(*) FROM outbox_events")) > 0
    _delete(couple["anna"], journal, choice)
    with maker() as session:
        columns = session.execute(
            text(
                "SELECT c.oid::regclass::text, quote_ident(a.attname) FROM pg_class c"
                " JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0"
                " WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace"
                "   AND NOT a.attisdropped"
            )
        ).all()
        found = {
            f"{table}.{column}:{name}"
            for table, column in columns
            for name in gone
            if session.scalar(
                text(f"SELECT EXISTS (SELECT 1 FROM {table} WHERE {column}::text LIKE :id)"),
                {"id": f"%{couple[name]}%"},
            )
        }
    assert found == set()


TRACES = {
    "activities.target_id": (
        "INSERT INTO activities (id, kind, occurred_at, source_event_id, space_id, target_type,"
        " target_id) VALUES (gen_random_uuid(), 'MEMORY_CREATED', now(), gen_random_uuid(),"
        " :space, 'MEMORY', :memory)"
    ),
    "notifications.target_id": (
        "INSERT INTO notifications (id, kind, recipient_account_id, source_event_id, space_id,"
        " target_type, target_id) VALUES (gen_random_uuid(), 'REMINDER_CREATED', :ben,"
        " gen_random_uuid(), :space, 'MEMORY', :memory)"
    ),
    "story_item_view_aggregates.item_id": (
        "INSERT INTO story_item_view_aggregates (space_id, viewer_account_id, item_kind, item_id,"
        " distinct_view_days_capped, last_counted_local_date, last_viewed_at)"
        " VALUES (:space, :ben, 'MEMORY', :memory, 1, current_date, now())"
    ),
    "create_receipts.resource_id": (
        "INSERT INTO create_receipts (id, space_id, account_id, resource_type, idempotency_key,"
        " request_fingerprint, resource_id) VALUES (gen_random_uuid(), :space, :ben, 'COMMENT',"
        " gen_random_uuid(), repeat('a', 64), :memory)"
    ),
    "attachment_playback_grants.parent_id": (
        "INSERT INTO attachment_playback_grants (id, space_id, attachment_id, session_id,"
        " parent_type, parent_id, token_hash, expires_at) VALUES (gen_random_uuid(), :space,"
        " :photo_ben, :session, 'MEMORY', :memory,"
        " md5(CAST(:memory AS text)) || md5(CAST(:memory AS text)), now() + interval '1 hour')"
    ),
    "reminders.source_id": (
        "INSERT INTO reminders (id, owner_id, space_id, privacy_class, version, payload,"
        " schedule_type, once_at, source, source_type, source_id, rule_key)"
        " VALUES (gen_random_uuid(), :ben, :space, 'SPACE_SHARED', 1,"
        " '{\"title\": \"x\"}'::jsonb, 'ONCE', now(), 'GENERATED', 'MEMORY', :memory, 'rule')"
    ),
}


@pytest.mark.parametrize("trace", TRACES)
@pytest.mark.parametrize(("choice", "kept"), [(KEEP, 1), (OWN, 0), (ALL, 0)])
def test_every_kind_of_trace_goes_with_the_content(  # type: ignore[no-untyped-def]
    maker, journal, couple, trace, choice, kept
) -> None:
    table, column = trace.split(".")
    count = text(f"SELECT count(*) FROM {table} WHERE {column} = :id")
    with maker.begin() as session:
        sign_in(session, session.get(Account, couple["ben"]))
        device = session.scalar(
            text("SELECT id FROM device_sessions WHERE account_id = :ben"), {"ben": couple["ben"]}
        )
        # Only the rows below count, not those the fixture's own events left.
        for owner in ("anna", "ben"):
            session.execute(
                text(f"DELETE FROM {table} WHERE {column} = :id"), {"id": couple[f"memory_{owner}"]}
            )
            session.execute(
                text(TRACES[trace]),
                {
                    "space": couple["space"],
                    "ben": couple["ben"],
                    "photo_ben": couple["photo_ben"],
                    "session": device,
                    "memory": couple[f"memory_{owner}"],
                },
            )
    _delete(couple["anna"], journal, choice)
    with maker() as session:
        assert session.scalar(count, {"id": couple["memory_anna"]}) == kept
        # What points at the partner's own content stays.
        assert session.scalar(count, {"id": couple["memory_ben"]}) == 1


def test_every_space_is_erased_with_the_partners_comments(maker, journal, couple) -> None:  # type: ignore[no-untyped-def]
    with maker.begin() as session:
        cleo = make_account(session, "Cleo")
        others = []
        # Several, so that one sorts before and one after the first Space.
        for _ in range(4):
            space = make_space(session, session.get(Account, couple["anna"]))
            relationship.add_member(session, space.id, cleo)
            memory = _memory(session, space.id, couple["anna"], "elsewhere")
            comment = Comment(
                space_id=space.id,
                owner_id=cleo.id,
                privacy_class=SHARED,
                target_type=CommentTarget.MEMORY.value,
                target_id=memory,
                payload=CommentPayload(body="hi"),
            )
            session.add(comment)
            session.flush()
            others.append((memory, comment.id))
    _delete(couple["anna"], journal, OWN)
    assert _left(maker, couple) == _all(couple) - OWN_GONE
    with maker() as session:
        for memory, comment_id in others:
            assert session.get(Memory, memory) is None
            assert session.get(Comment, comment_id) is None


@pytest.mark.parametrize("choice", [OWN, ALL])
def test_an_active_member_is_never_erased(maker, couple, choice) -> None:  # type: ignore[no-untyped-def]
    with maker() as session, pytest.raises(RuntimeError, match="Membership ended"):
        erase_shared_content(session, couple["anna"], choice)
    assert _left(maker, couple) == _all(couple)


def test_the_partners_plan_survives_the_erased_wish(maker, journal, couple) -> None:  # type: ignore[no-untyped-def]
    with maker() as session:
        before = session.get(Plan, couple["plan_ben"]).updated_at
    _delete(couple["anna"], journal, ALL)
    with maker() as session:
        plan = session.get(Plan, couple["plan_ben"])
        assert plan.source_wish_id is None
        assert (plan.payload.title, plan.owner_id) == ("plan ben", couple["ben"])
        assert plan.updated_at == before


def test_the_partners_photo_in_erased_content_goes_too(maker, journal, couple) -> None:  # type: ignore[no-untyped-def]
    with maker.begin() as session:
        photo = _photo(session, couple["space"], couple["ben"], couple["memory_anna"], 1)
    _delete(couple["anna"], journal, OWN)
    with maker() as session:
        assert session.get(Attachment, photo) is None
        assert session.get(Attachment, couple["photo_ben"]) is not None


def test_a_photo_that_is_still_used_elsewhere_stays(maker, journal, couple) -> None:  # type: ignore[no-untyped-def]
    with maker.begin() as session:
        photo = _photo(session, couple["space"], couple["ben"], couple["memory_anna"], 1)
        session.get(Plan, couple["plan_ben"]).cover_attachment_id = photo
    _delete(couple["anna"], journal, OWN)
    with maker() as session:
        assert session.get(Attachment, photo) is not None
        assert session.get(Plan, couple["plan_ben"]).cover_attachment_id == photo


@pytest.mark.parametrize(("choice", "kept"), [(KEEP, True), (OWN, False), (ALL, False)])
def test_own_files_leave_the_partners_plan(maker, journal, couple, choice, kept) -> None:  # type: ignore[no-untyped-def]
    with maker.begin() as session:
        files = {}
        for owner in ("anna", "ben"):
            file = _unbound_photo(session, couple["space"], couple[owner])
            session.add(PlanFileAttachment(plan_id=couple["plan_ben"], attachment_id=file))
            files[owner] = file
        cover = _unbound_photo(session, couple["space"], couple["anna"])
        session.get(Plan, couple["plan_ben"]).cover_attachment_id = cover
    _delete(couple["anna"], journal, choice)
    with maker() as session:
        assert (session.get(Attachment, files["anna"]) is not None) is kept
        assert (session.get(Attachment, cover) is not None) is kept
        assert session.get(Attachment, files["ben"]) is not None
        expected = cover if kept else None
        assert session.get(Plan, couple["plan_ben"]).cover_attachment_id == expected


@pytest.mark.parametrize(("choice", "kept"), [(KEEP, True), (OWN, True), (ALL, False)])
def test_people_and_their_dates_follow_the_creator(maker, journal, couple, choice, kept) -> None:  # type: ignore[no-untyped-def]
    with maker.begin() as session:
        people, dates = {}, {}
        for owner in ("anna", "ben"):
            person = RelatedPerson(
                space_id=couple["space"],
                owner_id=couple[owner],
                privacy_class=SHARED,
                payload=RelatedPersonPayload(display_name="Mia", relationship="FRIEND"),
            )
            session.add(person)
            session.flush()
            # The partner's date about the person goes with the person.
            date = ImportantDate(
                space_id=couple["space"],
                owner_id=couple["ben"],
                privacy_class=SHARED,
                related_person_id=person.id,
                related_person_privacy_class=SHARED,
                type=ImportantDateType.CUSTOM.value,
                date=now().date(),
                repeats=DateRepeat.ANNUALLY.value,
                payload=ImportantDatePayload(label="Day"),
            )
            session.add(date)
            session.flush()
            people[owner], dates[owner] = person.id, date.id
    _delete(couple["anna"], journal, choice)
    with maker() as session:
        assert (session.get(RelatedPerson, people["anna"]) is not None) is kept
        assert (session.get(ImportantDate, dates["anna"]) is not None) is kept
        assert session.get(RelatedPerson, people["ben"]) is not None
        assert session.get(ImportantDate, dates["ben"]) is not None


def _recap(session, space: UUID, month: int, sources: list[UUID]) -> UUID:  # type: ignore[no-untyped-def]
    edition = RecapEdition(
        space_id=space,
        kind="MONTH",
        year=2026,
        month=month,
        timezone="Europe/Berlin",
        locale="de-DE",
        starts_on=now().date(),
        through_on=now().date(),
        is_partial=False,
        status="READY",
        request_token=uuid4(),
        payload=RecapPayload(headline="Our month"),
    )
    session.add(edition)
    session.flush()
    for position, source in enumerate(sources):
        session.add(
            RecapSource(
                edition_id=edition.id,
                kind=RecapSourceKind.MEMORY.value,
                source_id=source,
                source_version=1,
                position=position,
            )
        )
    session.flush()
    return edition.id


@pytest.mark.parametrize(("choice", "kept"), [(KEEP, True), (OWN, False), (ALL, False)])
def test_recaps_with_erased_content_go(maker, journal, couple, choice, kept) -> None:  # type: ignore[no-untyped-def]
    with maker.begin() as session:
        mixed = _recap(session, couple["space"], 1, [couple["memory_anna"], couple["memory_ben"]])
        bens = _recap(session, couple["space"], 2, [couple["memory_ben"]])
        comment = Comment(
            space_id=couple["space"],
            owner_id=couple["ben"],
            privacy_class=SHARED,
            target_type=CommentTarget.MEMORY.value,
            target_id=mixed,
            payload=CommentPayload(body="so nice"),
        )
        session.add(comment)
        session.flush()
        comment_id = comment.id
    _delete(couple["anna"], journal, choice)
    with maker() as session:
        assert (session.get(RecapEdition, mixed) is not None) is kept
        assert (session.get(Comment, comment_id) is not None) is kept
        assert session.get(RecapEdition, bens) is not None


def test_the_partners_answer_and_its_discussion_survive(maker, journal, couple) -> None:  # type: ignore[no-untyped-def]
    with maker.begin() as session:
        root = session.get(Memory, couple["memory_anna"])
        answer = session.get(Memory, couple["memory_ben"])
        kind = next(iter(ExperienceKind)).value
        root.experience_kind = answer.experience_kind = kind
        session.flush()
        root.experience_root_id = answer.experience_root_id = root.id
    _delete(couple["anna"], journal, OWN)
    with maker() as session:
        assert session.get(Memory, couple["memory_anna"]) is None
        survivor = session.get(Memory, couple["memory_ben"])
        assert survivor.experience_root_id == couple["memory_ben"]
        # The partner's comment on the thread moved along; the person's own went.
        moved = session.get(Comment, couple["comment_ben_on_anna"])
        assert moved.target_id == couple["memory_ben"]
        assert session.get(Comment, couple["comment_anna_on_anna"]) is None


def test_failing_media_storage_never_brings_content_back(
    maker, journal, couple, monkeypatch
) -> None:  # type: ignore[no-untyped-def]
    from eimir.attachments import service as attachments

    with maker.begin() as session:
        photo = _photo(session, couple["space"], couple["ben"], couple["memory_anna"], 1)

    class Broken:
        def delete(self, _key: str) -> None:
            raise OSError("storage down")

    with monkeypatch.context() as broken:
        broken.setattr(attachments, "get_media_store", lambda: Broken())
        with pytest.raises(DeletionMediaCleanupError):
            _delete(couple["anna"], journal, OWN)
    with maker() as session:
        assert session.get(Memory, couple["memory_anna"]) is None
        left = session.get(Attachment, photo)
        assert left is None or left.status == AttachmentStatus.DELETE_FAILED.value
    _delete(couple["anna"], journal, OWN)


def test_the_api_passes_the_choice_and_keeps_without_one(
    production_client, journal, monkeypatch
) -> None:  # type: ignore[no-untyped-def]
    from eimir.api.v1 import account as account_api

    client, maker = production_client
    monkeypatch.setattr(account_api.recent_auth, "require_grant", lambda *_, **__: None)
    for body, expected in (
        ({}, KEEP),
        ({"sharedContent": "KEEP"}, KEEP),
        ({"sharedContent": "OWN"}, OWN),
        ({"sharedContent": "ALL_CREATED"}, ALL),
    ):
        with maker.begin() as session:
            account = make_account(session, "Anna")
            token, account_id = sign_in(session, account), account.id
        response = client.post(
            "/api/v1/account/deletion",
            headers=auth(token),
            json={"confirmation": "DELETE_ACCOUNT", **body},
        )
        assert response.status_code == 202, response.text
        assert journal.read_all()[-1].shared_content is expected
        with maker() as session:
            assert session.get(AccountDeletion, account_id).shared_content == expected.value
    with maker.begin() as session:
        token = sign_in(session, make_account(session, "Ben"))
    refused = client.post(
        "/api/v1/account/deletion",
        headers=auth(token),
        json={"confirmation": "DELETE_ACCOUNT", "sharedContent": "EVERYTHING"},
    )
    assert refused.status_code == 422
    assert len(journal.read_all()) == 4


def test_the_worker_job_uses_the_recorded_choice(maker, journal, couple) -> None:  # type: ignore[no-untyped-def]
    entry = journal.accept(couple["anna"], accepted_at=now(), shared_content=ALL)
    with maker.begin() as session:
        apply_accepted_tombstone(
            session,
            couple["anna"],
            accepted_at=entry.accepted_at,
            shared_content=entry.shared_content,
        )
    with maker.begin() as session:
        deletion_jobs._handle(
            session,
            {"account_id": str(couple["anna"]), "accepted_at": entry.accepted_at.isoformat()},
        )
    assert _left(maker, couple) == _all(couple) - ALL_GONE


def test_startup_restores_the_choice_after_a_crash(maker, journal, couple, monkeypatch) -> None:  # type: ignore[no-untyped-def]
    # The journal entry was written, the database commit was lost.
    journal.accept(couple["anna"], accepted_at=now(), shared_content=OWN)
    monkeypatch.setenv("EIMIR_ACCOUNT_DELETION_INSTANCE_ID", str(journal.instance_id))
    monkeypatch.setattr(deletion_self_service, "_configured_journal", lambda *_: journal)
    deletion_self_service.reconcile_configured_deletions_on_startup()
    with maker() as session:
        assert session.get(AccountDeletion, couple["anna"]).shared_content == OWN.value


def test_another_space_and_couple_are_untouched(maker, journal, couple) -> None:  # type: ignore[no-untyped-def]
    with maker.begin() as session:
        cleo, dana = make_account(session, "Cleo"), make_account(session, "Dana")
        other = make_space(session, cleo)
        relationship.add_member(session, other.id, dana)
        foreign = _memory(session, other.id, cleo.id, "foreign")
    _delete(couple["anna"], journal, ALL)
    with maker() as session:
        assert session.get(Memory, foreign) is not None


def test_repeating_and_restoring_apply_the_same_choice(maker, journal, couple) -> None:  # type: ignore[no-untyped-def]
    _delete(couple["anna"], journal, OWN)
    _delete(couple["anna"], journal, OWN)
    purge_final_tombstones(apply=True)
    # A backup from before the deletion brings the Account and a memory back.
    with maker.begin() as session:
        anna = Account(id=couple["anna"], display_name="Anna")
        session.add(anna)
        session.flush()
        session.execute(
            text(
                "INSERT INTO memberships (id, space_id, account_id, role, status, joined_at)"
                " VALUES (gen_random_uuid(), :space, :account, 'PARTNER', 'ACTIVE', now())"
            ),
            {"space": couple["space"], "account": couple["anna"]},
        )
        session.flush()
        restored = _memory(session, couple["space"], couple["anna"], "restored")
    assert reconcile(journal.path, instance_id=journal.instance_id) == 1
    with maker() as session:
        assert session.get(Memory, restored) is None


def test_a_conflicting_choice_is_refused(maker, journal, couple) -> None:  # type: ignore[no-untyped-def]
    entry = journal.accept(couple["anna"], accepted_at=now(), shared_content=KEEP)
    converge_accepted_deletion(couple["anna"], accepted_at=entry.accepted_at, shared_content=KEEP)
    with pytest.raises(DeletionAcceptanceConflictError):
        converge_accepted_deletion(
            couple["anna"], accepted_at=entry.accepted_at, shared_content=ALL
        )
    assert _left(maker, couple) == _all(couple)


def test_the_first_choice_in_the_journal_is_final(journal) -> None:  # type: ignore[no-untyped-def]
    account = uuid4()
    journal.accept(account, accepted_at=now(), shared_content=OWN)
    assert journal.accept(account, accepted_at=now(), shared_content=ALL).shared_content is OWN
    assert [entry.shared_content for entry in journal.read_all()] == [OWN]


def test_keeping_writes_the_existing_journal_format(journal) -> None:  # type: ignore[no-untyped-def]
    journal.accept(uuid4(), accepted_at=now())
    record = json.loads(journal.path.read_text().splitlines()[1])
    assert "sharedContent" not in record
    assert [entry.shared_content for entry in journal.read_all()] == [KEEP]


@pytest.mark.parametrize("value", ["KEEP", "own", "", None, 1, ["OWN"]])
def test_an_invalid_choice_in_the_journal_fails_closed(journal, value) -> None:  # type: ignore[no-untyped-def]
    from eimir.identity import deletion_journal

    journal.accept(uuid4(), accepted_at=now(), shared_content=OWN)
    header, line = journal.path.read_text().splitlines()
    record = json.loads(line)
    del record["digest"]
    record["sharedContent"] = value
    record["digest"] = deletion_journal._digest(record)
    journal.path.write_bytes(
        header.encode() + b"\n" + deletion_journal._canonical_json(record) + b"\n"
    )
    with pytest.raises(DeletionJournalError):
        journal.read_all()


def test_changing_a_recorded_choice_breaks_the_digest(journal) -> None:  # type: ignore[no-untyped-def]
    journal.accept(uuid4(), accepted_at=now(), shared_content=OWN)
    raw = journal.path.read_bytes()
    journal.path.write_bytes(raw.replace(b'"OWN"', b'"ALL_CREATED"'))
    with pytest.raises(DeletionJournalError):
        journal.read_all()


def test_every_shared_table_has_a_reviewed_outcome(session) -> None:  # type: ignore[no-untyped-def]
    from eimir.authorization.retention import owner_only_cleanup_table_names
    from eimir.identity.deletion_content import CREATED, NOT_ERASED
    from eimir.identity.deletion_content import OWN as OWN_MODELS

    covered = {model.__tablename__ for model in (*OWN_MODELS, *CREATED)} | NOT_ERASED
    rows = session.execute(
        text(
            "SELECT conrelid::regclass::text, pg_get_constraintdef(oid) FROM pg_constraint"
            " WHERE contype = 'c' AND pg_get_constraintdef(oid) LIKE '%privacy_class%'"
        )
    ).all()
    private_only = {
        table
        for table, definition in rows
        if "OWNER_ONLY" in definition and "SPACE_SHARED" not in definition
    }
    tables = set(owner_only_cleanup_table_names()) - {"privacy_probes"}
    assert tables - private_only - covered == set()
    assert covered <= tables
