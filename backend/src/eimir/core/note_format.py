"""Formatted note text: the strict block allowlist shared by every note kind.

``body`` stays the canonical plain text of a note. ``blocks`` holds the same lines with
their format and exists only when there is format to keep, so an unformatted note is
stored exactly as it always was. A highlight names its person relative to the note's
creator, never by account id: exports, imports and the anonymous former member need no
rewriting.
"""

from __future__ import annotations

import re
import unicodedata
from collections.abc import Sequence
from difflib import SequenceMatcher
from enum import StrEnum
from typing import Annotated
from uuid import uuid4

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

MAX_BLOCKS = 2_000
MAX_RUNS = 400
# Above this, lines are paired by position: alignment stays cheap for any input.
_ALIGNMENT_LIMIT = 250_000

BULLET_PREFIX = "• "
OPEN_PREFIX = "☐ "
DONE_PREFIX = "☑ "
_BULLET = re.compile(r"^•\s+")
_CHECKBOX = re.compile(r"^([☐☑])\s+")
_LINE_BREAKS = "\r\n\v\f\x85\u2028\u2029"

CheckboxId = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{1,36}$")]


class NoteBlockKind(StrEnum):
    PARAGRAPH = "PARAGRAPH"
    HEADING = "HEADING"
    BULLET = "BULLET"
    CHECK = "CHECK"


class NoteColor(StrEnum):
    """The calm paper colours a note may have; the values live in the design tokens."""

    WHITE = "WHITE"
    SAND = "SAND"
    SAGE = "SAGE"
    SKY = "SKY"
    ROSE = "ROSE"
    LILAC = "LILAC"


class NoteAuthor(StrEnum):
    """Whose highlight it is, seen from the note's creator."""

    OWNER = "OWNER"
    PARTNER = "PARTNER"


class NoteRun(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    text: str
    bold: bool = Field(default=False, exclude_if=lambda value: not value)
    highlight: NoteAuthor | None = Field(default=None, exclude_if=lambda value: value is None)


class NoteBlock(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    kind: NoteBlockKind
    runs: tuple[NoteRun, ...] = ()
    id: CheckboxId | None = Field(default=None, exclude_if=lambda value: value is None)
    checked: bool = Field(default=False, exclude_if=lambda value: not value)

    @property
    def text(self) -> str:
        return "".join(run.text for run in self.runs)

    @property
    def line(self) -> str:
        return _prefix(self) + self.text


def _prefix(block: NoteBlock) -> str:
    if block.kind is NoteBlockKind.BULLET:
        return BULLET_PREFIX
    if block.kind is NoteBlockKind.CHECK:
        return DONE_PREFIX if block.checked else OPEN_PREFIX
    return ""


def _clean(text: str) -> str:
    """One line of text: breaks become spaces and control characters go."""
    return "".join(
        " " if character in _LINE_BREAKS else character
        for character in text
        if character == "\t" or character in _LINE_BREAKS or unicodedata.category(character) != "Cc"
    )


def _merged(runs: Sequence[NoteRun]) -> tuple[NoteRun, ...]:
    """Adjacent runs of one format become one; empty runs go."""
    result: list[NoteRun] = []
    for run in runs:
        text = _clean(run.text)
        if not text:
            continue
        last = result[-1] if result else None
        if last is not None and (last.bold, last.highlight) == (run.bold, run.highlight):
            result[-1] = last.model_copy(update={"text": last.text + text})
        else:
            result.append(run.model_copy(update={"text": text}))
    return tuple(result)


def _is_blank(block: NoteBlock) -> bool:
    return not block.text.strip()


def _has_format(block: NoteBlock) -> bool:
    return block.kind in (NoteBlockKind.HEADING, NoteBlockKind.CHECK) or any(
        run.bold or run.highlight is not None for run in block.runs
    )


def normalize(blocks: Sequence[NoteBlock]) -> tuple[NoteBlock, ...] | None:
    """The stored form, or ``None`` when plain text says the same."""
    cleaned = canonical(blocks)
    return cleaned if any(_has_format(block) for block in cleaned) else None


def canonical(blocks: Sequence[NoteBlock]) -> tuple[NoteBlock, ...]:
    """Clean text, merged runs, unique checkbox ids, no blank lines at the edges."""
    cleaned: list[NoteBlock] = []
    ids: set[str] = set()
    for block in blocks:
        check = block.kind is NoteBlockKind.CHECK
        identifier = block.id if check else None
        if check and (identifier is None or identifier in ids):
            identifier = str(uuid4())
        if identifier is not None:
            ids.add(identifier)
        cleaned.append(
            NoteBlock(
                kind=block.kind,
                runs=_merged(block.runs),
                id=identifier,
                checked=check and block.checked,
            )
        )
    while cleaned and _is_blank(cleaned[0]):
        cleaned.pop(0)
    while cleaned and _is_blank(cleaned[-1]):
        cleaned.pop()
    return tuple(cleaned)


def to_body(blocks: Sequence[NoteBlock]) -> str:
    """The plain text every reader without formatting sees, saves and exports."""
    return "\n".join(block.line for block in blocks)


def plain_lines(body: str, blocks: Sequence[NoteBlock] | None) -> list[str]:
    """The words without line markers, for excerpts."""
    lines = (
        [block.text for block in blocks]
        if blocks
        else [_BULLET.sub("", line) for line in body.split("\n")]
    )
    return [line.strip() for line in lines if line.strip()]


def set_checked(
    blocks: Sequence[NoteBlock], checkbox_id: str, checked: bool
) -> tuple[NoteBlock, ...] | None:
    """The blocks with one box set, or ``None`` when there is no such box."""
    if not any(block.id == checkbox_id for block in blocks):
        return None
    return tuple(
        block.model_copy(update={"checked": checked}) if block.id == checkbox_id else block
        for block in blocks
    )


def claim_highlights(
    blocks: Sequence[NoteBlock], *, writer: NoteAuthor, stored: Sequence[NoteBlock] | None
) -> tuple[NoteBlock, ...]:
    """A writer keeps the other person's highlights but never sets the first one for them."""
    known = {run.highlight for block in stored or () for run in block.runs} | {writer, None}
    return tuple(
        block.model_copy(
            update={
                "runs": tuple(
                    run if run.highlight in known else run.model_copy(update={"highlight": writer})
                    for run in block.runs
                )
            }
        )
        for block in blocks
    )


def _parsed(line: str, kind: NoteBlockKind) -> NoteBlock:
    """One line an older client wrote, as a block; ``kind`` applies without a marker."""
    box = _CHECKBOX.match(line)
    if box:
        return NoteBlock(
            kind=NoteBlockKind.CHECK,
            runs=(NoteRun(text=line[box.end() :]),),
            checked=box.group(1) == DONE_PREFIX[0],
        )
    bullet = _BULLET.match(line)
    if bullet:
        return NoteBlock(kind=NoteBlockKind.BULLET, runs=(NoteRun(text=line[bullet.end() :]),))
    return NoteBlock(kind=kind, runs=(NoteRun(text=line),))


def _slice(runs: Sequence[NoteRun], start: int, end: int) -> list[NoteRun]:
    result: list[NoteRun] = []
    offset = 0
    for run in runs:
        piece = run.text[max(0, start - offset) : max(0, end - offset)]
        if piece:
            result.append(run.model_copy(update={"text": piece}))
        offset += len(run.text)
    return result


def _rewritten(old: NoteBlock, line: str) -> NoteBlock:
    """A line changed by an older client keeps its kind and the marks around the change."""
    heading = old.kind is NoteBlockKind.HEADING
    new = _parsed(line, NoteBlockKind.HEADING if heading else NoteBlockKind.PARAGRAPH)
    before, after = old.text, new.text
    shorter = min(len(before), len(after))
    prefix = 0
    while prefix < shorter and before[prefix] == after[prefix]:
        prefix += 1
    suffix = 0
    while suffix < shorter - prefix and before[-1 - suffix] == after[-1 - suffix]:
        suffix += 1
    runs = (
        *_slice(old.runs, 0, prefix),
        NoteRun(text=after[prefix : len(after) - suffix]),
        *_slice(old.runs, len(before) - suffix, len(before)),
    )
    return new.model_copy(update={"runs": runs, "id": old.id})


def apply_plain_body(blocks: Sequence[NoteBlock], body: str) -> tuple[NoteBlock, ...] | None:
    """Keep the format of a note an older client saved as plain text."""
    old_lines = [block.line for block in blocks]
    new_lines = body.split("\n")
    shared = min(len(old_lines), len(new_lines))
    start = 0
    while start < shared and old_lines[start] == new_lines[start]:
        start += 1
    end = 0
    while end < shared - start and old_lines[-1 - end] == new_lines[-1 - end]:
        end += 1
    old_middle = old_lines[start : len(old_lines) - end]
    new_middle = new_lines[start : len(new_lines) - end]
    if len(old_middle) * len(new_middle) <= _ALIGNMENT_LIMIT:
        steps = [
            (old_from, old_to, new_from, new_to)
            for _tag, old_from, old_to, new_from, new_to in SequenceMatcher(
                a=old_middle, b=new_middle, autojunk=False
            ).get_opcodes()
        ]
    else:
        steps = [(0, len(old_middle), 0, len(new_middle))]

    result = list(blocks[:start])
    for old_from, old_to, new_from, new_to in steps:
        old = blocks[start + old_from : start + old_to]
        for index, line in enumerate(new_middle[new_from:new_to]):
            if index >= len(old):
                result.append(_parsed(line, NoteBlockKind.PARAGRAPH))
            elif old[index].line == line:
                result.append(old[index])
            else:
                result.append(_rewritten(old[index], line))
    result.extend(blocks[len(blocks) - end :])
    return normalize(result)
