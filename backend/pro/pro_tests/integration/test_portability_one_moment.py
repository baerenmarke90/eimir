"""Everything one moment may hold survives an export and import, with remapped references."""

from __future__ import annotations

from pathlib import Path
from uuid import UUID

import pytest
from sqlalchemy import select

from eimir.attachments import binding
from eimir.heart_moments.models import HeartMoment
from eimir.milestones.models import Milestone
from eimir.places.models import Place
from eimir.places.ordered import heart_moment_places, milestone_places
from pro_tests.integration.test_portability_media import _context, _upload_photo
from pro_tests.support.portability import export_bytes, import_bytes, target_space
from tests.conftest import auth, requires_database
from tests.integration.test_related_person_attachments import couple as couple

pytestmark = [pytest.mark.integration, requires_database]


def _post(client, couple, path, body):  # type: ignore[no-untyped-def]
    created = client.post(
        f"/api/v1/spaces/{couple['space'].id}/{path}", json=body, headers=auth(couple["token_a"])
    )
    assert created.status_code == 201, created.text
    return created.json()


def test_a_full_milestone_and_heart_moment_survive_the_round_trip(
    client, couple, session, tmp_path: Path
) -> None:  # type: ignore[no-untyped-def]
    one, two = (_post(client, couple, "places", {"name": name})["id"] for name in ("One", "Two"))
    first, cover = (_upload_photo(client, couple, session) for _ in range(2))
    milestone = _post(
        client,
        couple,
        "milestones",
        {
            "happenedOn": "2025-12-30",
            "happenedUntil": "2026-01-02",
            "tags": ["Home"],
            "placeIds": [two, one],
            "attachments": [
                {"attachmentId": first, "position": 0},
                {"attachmentId": cover, "position": 1},
            ],
            "selectedCoverAttachmentId": cover,
        },
    )
    reacted = client.put(
        f"/api/v1/spaces/{couple['space'].id}/milestones/{milestone['id']}"
        f"/attachments/{cover}/reaction",
        json={"reaction": "LOVE"},
        headers=auth(couple["token_a"]),
    )
    assert reacted.status_code == 200, reacted.text
    _post(
        client,
        couple,
        "heart-moments",
        {
            "title": "Ours",
            "text": "",
            "emotion": "LOVED",
            "visibility": "SHARED",
            "happenedOn": "2026-01-01",
            "happenedUntil": "2026-01-03",
            "placeIds": [two, one],
        },
    )
    target = target_space(session, couple)

    import_bytes(session, target, export_bytes(session, _context(couple), tmp_path))

    names = {
        place.id: place.payload.name
        for place in session.scalars(select(Place).where(Place.space_id == target.space_id))
    }
    restored = session.scalars(select(Milestone).where(Milestone.space_id == target.space_id)).one()
    gallery = binding.attachments_of_milestones(session, [restored.id])[restored.id]
    assert [entry.position for entry in gallery] == [0, 1]
    assert {entry.attachment.space_id for entry in gallery} == {target.space_id}
    assert restored.payload.selected_cover_attachment_id == gallery[1].attachment.id
    reaction = restored.payload.photo_reactions[0]
    assert reaction.attachment_id == gallery[1].attachment.id
    assert reaction.attachment_id != UUID(cover)
    assert (str(restored.happened_until), restored.payload.tags) == ("2026-01-02", ["Home"])
    assert [names[item] for item in milestone_places.identifiers(session, restored)] == [
        "Two",
        "One",
    ]
    assert set(restored.payload.place_order) == set(names)

    heart = session.scalars(
        select(HeartMoment).where(HeartMoment.space_id == target.space_id)
    ).one()
    assert (heart.payload.title, str(heart.happened_until)) == ("Ours", "2026-01-03")
    assert [names[item] for item in heart_moment_places.identifiers(session, heart)] == [
        "Two",
        "One",
    ]
