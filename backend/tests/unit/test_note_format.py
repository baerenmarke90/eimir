"""The formatted-note allowlist and the promise to older clients."""

from __future__ import annotations

import time

import pytest
from pydantic import ValidationError

from eimir.core.note_format import (
    NoteAuthor,
    NoteBlock,
    NoteBlockKind,
    NoteRun,
    apply_plain_body,
    claim_highlights,
    normalize,
    plain_lines,
    set_checked,
    to_body,
)
from eimir.shared_notes.models import SharedNotePayload

P, H, B, C = (
    NoteBlockKind.PARAGRAPH,
    NoteBlockKind.HEADING,
    NoteBlockKind.BULLET,
    NoteBlockKind.CHECK,
)


def run(text: str, *, bold: bool = False, highlight: NoteAuthor | None = None) -> NoteRun:
    return NoteRun(text=text, bold=bold, highlight=highlight)


def block(
    kind: NoteBlockKind, *runs: NoteRun | str, id: str | None = None, checked: bool = False
) -> NoteBlock:
    return NoteBlock(
        kind=kind,
        runs=tuple(run(item) if isinstance(item, str) else item for item in runs),
        id=id,
        checked=checked,
    )


FORMATTED = (
    block(H, "Arrival"),
    block(P, "Code ", run("4711", bold=True), " left of the door"),
    block(P, run("Breakfast?", highlight=NoteAuthor.PARTNER)),
    block(B, "towels"),
    block(C, "book train", id="box-1", checked=True),
    block(C, "pack", id="box-2"),
)


class TestStoredForm:
    def test_body_is_the_readable_text_with_line_markers(self) -> None:
        assert to_body(FORMATTED) == (
            "Arrival\nCode 4711 left of the door\nBreakfast?\n• towels\n☑ book train\n☐ pack"
        )

    def test_plain_paragraphs_and_bullets_need_no_blocks(self) -> None:
        assert normalize([block(P, "one"), block(B, "two")]) is None

    def test_adjacent_runs_merge_and_blank_edges_go(self) -> None:
        stored = normalize(
            [block(P), block(P, run("a", bold=True), "", run("b", bold=True)), block(P, " ")]
        )
        assert stored == (block(P, run("ab", bold=True)),)

    def test_checkbox_ids_are_unique_and_only_on_checkboxes(self) -> None:
        stored = normalize([block(C, "a", id="x"), block(C, "b", id="x"), block(H, "h", id="y")])
        assert stored is not None
        assert stored[0].id == "x"
        assert stored[1].id not in (None, "x")
        assert stored[2].id is None

    def test_line_breaks_and_control_characters_never_enter_a_line(self) -> None:
        stored = normalize([block(H, "a\nb\x00c\u2028d")])
        assert stored is not None
        assert stored[0].text == "a bc d"

    @pytest.mark.parametrize(
        "value",
        [
            {"kind": "IMAGE", "runs": []},
            {"kind": "PARAGRAPH", "runs": [{"text": "a", "italic": True}]},
            {"kind": "PARAGRAPH", "runs": [{"text": "a", "highlight": "red"}]},
            {"kind": "PARAGRAPH", "html": "<b>a</b>"},
            {"kind": "CHECK", "id": "<script>"},
        ],
    )
    def test_anything_outside_the_allowlist_is_rejected(self, value: dict[str, object]) -> None:
        with pytest.raises(ValidationError):
            NoteBlock.model_validate(value)

    def test_an_unformatted_payload_is_sealed_exactly_as_before(self) -> None:
        payload = SharedNotePayload(title="Door", body="Code\n• left")
        assert payload.seal() == {"title": "Door", "body": "Code\n• left"}

    def test_a_formatted_payload_round_trips(self) -> None:
        payload = SharedNotePayload(title="Door", body=to_body(FORMATTED), blocks=FORMATTED)
        assert SharedNotePayload.unseal(payload.seal()) == payload


class TestExcerpts:
    def test_excerpt_lines_carry_no_markers(self) -> None:
        assert plain_lines(to_body(FORMATTED), FORMATTED)[-3:] == ["towels", "book train", "pack"]

    def test_plain_notes_keep_literal_box_characters(self) -> None:
        assert plain_lines("☐ literal\n\n• item", None) == ["☐ literal", "item"]


class TestTicking:
    def test_sets_one_box_and_nothing_else(self) -> None:
        stored = set_checked(FORMATTED, "box-2", True)
        assert stored is not None
        assert stored[5].checked is True
        assert stored[:5] == FORMATTED[:5]

    def test_an_unknown_box_is_absent(self) -> None:
        assert set_checked(FORMATTED, "box-9", True) is None


class TestHighlights:
    def test_the_partners_highlight_is_kept_only_where_one_exists(self) -> None:
        partner = [block(P, run("x", highlight=NoteAuthor.PARTNER))]
        claimed = claim_highlights(partner, writer=NoteAuthor.OWNER, stored=None)
        assert claimed[0].runs[0].highlight is NoteAuthor.OWNER
        kept = claim_highlights(partner, writer=NoteAuthor.OWNER, stored=partner)
        assert kept[0].runs[0].highlight is NoteAuthor.PARTNER


class TestOlderClients:
    def test_an_unchanged_body_keeps_everything(self) -> None:
        assert apply_plain_body(FORMATTED, to_body(FORMATTED)) == FORMATTED

    def test_an_added_line_leaves_all_other_formatting(self) -> None:
        lines = to_body(FORMATTED).split("\n")
        stored = apply_plain_body(FORMATTED, "\n".join([*lines[:1], "Key box", *lines[1:]]))
        assert stored == (FORMATTED[0], block(P, "Key box"), *FORMATTED[1:])

    def test_a_changed_line_keeps_marks_around_the_change(self) -> None:
        body = to_body(FORMATTED).replace("left of", "right of")
        stored = apply_plain_body(FORMATTED, body)
        assert stored is not None
        assert stored[1].runs == (run("Code "), run("4711", bold=True), run(" right of the door"))

    def test_a_changed_heading_stays_a_heading(self) -> None:
        stored = apply_plain_body(FORMATTED, to_body(FORMATTED).replace("Arrival", "Arrivals"))
        assert stored is not None
        assert stored[0] == block(H, "Arrivals")

    def test_a_changed_checkbox_keeps_its_identity(self) -> None:
        stored = apply_plain_body(
            FORMATTED, to_body(FORMATTED).replace("☐ pack", "☑ pack the bags")
        )
        assert stored is not None
        assert stored[5] == block(C, "pack the bags", id="box-2", checked=True)

    def test_removing_the_last_format_returns_to_plain_text(self) -> None:
        assert apply_plain_body([block(C, "a", id="x")], "just text") is None

    def test_identical_lines_stay_cheap(self) -> None:
        blocks = [block(B, "same") for _ in range(1_999)] + [block(H, "end")]
        started = time.monotonic()
        stored = apply_plain_body(blocks, "\n".join(["x", *["• same"] * 9_000, "end"]))
        assert time.monotonic() - started < 5
        assert stored is not None
        assert stored[-1] == block(H, "end")
