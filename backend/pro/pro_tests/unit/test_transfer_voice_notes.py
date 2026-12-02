"""A bundle may bind one voice note to a Memory or a Heart Moment, never to a Plan."""

from __future__ import annotations

from types import ModuleType
from typing import Any

import pytest
from eimir_pro.portability import importer

from eimir.transfer import service as core


def _bundle(kind: str, voices: int) -> tuple[dict[str, list[dict[str, Any]]], list[dict[str, Any]]]:
    media = [
        {"sourceId": f"voice-{index}", "mediaType": "AUDIO", "size": 10} for index in range(voices)
    ]
    rows = [
        {"attachmentId": entry["sourceId"], "position": index} for index, entry in enumerate(media)
    ]
    parent: dict[str, Any] = {"id": "parent", "payload": {}}
    if kind in {"memories", "milestones"}:
        singular = "memory" if kind == "memories" else "milestone"
        links = {f"{singular}_attachments": [{**row, f"{singular}Id": "parent"} for row in rows]}
        parent["happenedOn"] = "2026-01-01"
    else:
        column = "attachmentId" if kind == "heart_moments" else "coverAttachmentId"
        parent[column] = rows[0]["attachmentId"]
        foreign_key = "heartMomentId" if kind == "heart_moments" else "planId"
        table = "heart_moment_attachments" if kind == "heart_moments" else "plan_attachments"
        links = {table: [{**row, foreign_key: "parent"} for row in rows[1:]]}
    return {kind: [parent], **links}, media


@pytest.mark.parametrize("module", [core, importer], ids=["core", "portability"])
@pytest.mark.parametrize("kind", ["memories", "heart_moments", "milestones"])
def test_one_voice_note_travels_with_its_moment(module: ModuleType, kind: str) -> None:
    module._validate_experience_galleries(*_bundle(kind, 1))


@pytest.mark.parametrize("module", [core, importer], ids=["core", "portability"])
@pytest.mark.parametrize(
    ("kind", "voices"), [("memories", 2), ("heart_moments", 2), ("milestones", 2), ("plans", 1)]
)
def test_other_voice_bindings_are_refused(module: ModuleType, kind: str, voices: int) -> None:
    with pytest.raises(module.TransferArchiveError):
        module._validate_experience_galleries(*_bundle(kind, voices))
