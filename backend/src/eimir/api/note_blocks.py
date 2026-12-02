"""The formatted text of a note on the wire, seen from the person asking.

Stored highlights name a person relative to the note's creator; the API says ``OWN`` or
``PARTNER`` so a client needs no account ids to choose the person's colour.
"""

from __future__ import annotations

from collections.abc import Sequence
from enum import StrEnum
from typing import Annotated

from pydantic import ConfigDict, Field

from eimir.api.schema import ApiModel
from eimir.core.note_format import (
    MAX_BLOCKS,
    MAX_RUNS,
    CheckboxId,
    NoteAuthor,
    NoteBlock,
    NoteBlockKind,
    NoteRun,
)


class NoteHighlight(StrEnum):
    OWN = "OWN"
    PARTNER = "PARTNER"


class NoteRunView(ApiModel):
    model_config = ConfigDict(extra="forbid")

    text: str
    bold: bool = False
    highlight: NoteHighlight | None = None


class NoteBlockView(ApiModel):
    """One line of a note. ``id`` and ``checked`` belong to checkboxes only."""

    model_config = ConfigDict(extra="forbid")

    kind: NoteBlockKind
    runs: list[NoteRunView]
    id: CheckboxId | None = None
    checked: bool = False


class NoteBlockWrite(NoteBlockView):
    runs: Annotated[list[NoteRunView], Field(max_length=MAX_RUNS)]


NoteBlocksWrite = Annotated[list[NoteBlockWrite], Field(max_length=MAX_BLOCKS)]


def _other(author: NoteAuthor) -> NoteAuthor:
    return NoteAuthor.PARTNER if author is NoteAuthor.OWNER else NoteAuthor.OWNER


def block_views(
    blocks: Sequence[NoteBlock] | None, viewer: NoteAuthor
) -> list[NoteBlockView] | None:
    if blocks is None:
        return None
    highlights = {
        None: None,
        viewer: NoteHighlight.OWN,
        _other(viewer): NoteHighlight.PARTNER,
    }
    return [
        NoteBlockView(
            kind=block.kind,
            runs=[
                NoteRunView(text=run.text, bold=run.bold, highlight=highlights[run.highlight])
                for run in block.runs
            ],
            id=block.id,
            checked=block.checked,
        )
        for block in blocks
    ]


def stored_blocks(
    blocks: Sequence[NoteBlockView] | None, writer: NoteAuthor
) -> tuple[NoteBlock, ...] | None:
    if blocks is None:
        return None
    authors = {
        None: None,
        NoteHighlight.OWN: writer,
        NoteHighlight.PARTNER: _other(writer),
    }
    return tuple(
        NoteBlock(
            kind=block.kind,
            runs=tuple(
                NoteRun(text=run.text, bold=run.bold, highlight=authors[run.highlight])
                for run in block.runs
            ),
            id=block.id,
            checked=block.checked,
        )
        for block in blocks
    )
