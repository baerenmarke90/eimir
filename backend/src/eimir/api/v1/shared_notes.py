"""HTTP contract for shared notes (#1969)."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Self
from uuid import UUID

from fastapi import APIRouter, Path, Query, Response, status
from pydantic import ConfigDict, Field, field_validator, model_validator
from pydantic.json_schema import SkipJsonSchema

from eimir.api.authors import resolve_author_summaries
from eimir.api.concurrency import IfMatchVersion, etag_for
from eimir.api.deps import Authorization, DbSession
from eimir.api.errors import problem_responses
from eimir.api.note_blocks import NoteBlocksWrite, NoteBlockView, block_views, stored_blocks
from eimir.api.schema import ApiModel, AuthorSummary, ResourceCapabilities
from eimir.core.context_tags import ContextTags, unique_tags
from eimir.core.note_format import CheckboxId, NoteAuthor, NoteColor
from eimir.shared_notes import service
from eimir.shared_notes.models import (
    BODY_MAX_LENGTH,
    TITLE_MAX_LENGTH,
    TRASH_RETENTION,
    SharedNote,
)

router = APIRouter(tags=["shared-notes"])

ETAG_HEADERS = {
    "ETag": {
        "description": "Resource version to use for the next If-Match write request.",
        "schema": {"type": "string"},
    }
}


class SharedNoteCreate(ApiModel):
    model_config = ConfigDict(extra="forbid")

    # Both are optional individually; the service requires at least one of them.
    title: Annotated[str | None, Field(max_length=TITLE_MAX_LENGTH * 2)] = None
    body: Annotated[str | None, Field(max_length=BODY_MAX_LENGTH * 2)] = None
    # Formatted text. It replaces ``body``, which the server then derives.
    blocks: NoteBlocksWrite | None = None
    pinned: bool = False
    color: NoteColor = NoteColor.WHITE
    tags: ContextTags = Field(default_factory=list)

    _unique_tags = field_validator("tags")(unique_tags)

    @model_validator(mode="after")
    def _one_text(self) -> Self:
        if self.body is not None and self.blocks is not None:
            raise ValueError("supply either body or blocks")
        return self


class SharedNoteUpdate(ApiModel):
    """Partial text update. Pinning is a separate state, see ``SharedNotePresentation``."""

    model_config = ConfigDict(extra="forbid")

    title: Annotated[str | None, Field(max_length=TITLE_MAX_LENGTH * 2)] = None
    body: Annotated[str | None, Field(max_length=BODY_MAX_LENGTH * 2)] = None
    # Formatted text. A client that sends only ``body`` cannot see formatting; the
    # server then keeps it wherever the text still allows it.
    blocks: NoteBlocksWrite | None = None
    color: NoteColor | SkipJsonSchema[None] = None
    tags: ContextTags | SkipJsonSchema[None] = None

    _unique_tags = field_validator("tags")(unique_tags)

    @model_validator(mode="after")
    def _validate_patch(self) -> Self:
        if not self.model_fields_set:
            raise ValueError("at least one field must be supplied")
        for name in ("color", "tags"):
            if name in self.model_fields_set and getattr(self, name) is None:
                raise ValueError(f"{name} must not be null")
        if "blocks" in self.model_fields_set:
            if self.blocks is None:
                raise ValueError("blocks must not be null")
            if "body" in self.model_fields_set:
                raise ValueError("supply either body or blocks")
        return self


class SharedNoteCheckbox(ApiModel):
    model_config = ConfigDict(extra="forbid")

    checked: bool


class SharedNotePresentation(ApiModel):
    """Whether a note is pinned (overview and Wir) and whether Wir hides its excerpt."""

    model_config = ConfigDict(extra="forbid")

    pinned: bool | None = None
    wir_title_only: bool | None = None

    @model_validator(mode="after")
    def _validate_patch(self) -> Self:
        if not self.model_fields_set:
            raise ValueError("at least one field must be supplied")
        if "pinned" in self.model_fields_set and self.pinned is None:
            raise ValueError("pinned must not be null")
        if "wir_title_only" in self.model_fields_set and self.wir_title_only is None:
            raise ValueError("wirTitleOnly must not be null")
        return self


class SharedNoteDetail(ApiModel):
    id: UUID
    space_id: UUID
    created_by: UUID
    title: str
    body: str
    # The lines with their format; null when the note is plain text.
    blocks: list[NoteBlockView] | None = None
    color: NoteColor = NoteColor.WHITE
    tags: ContextTags = Field(default_factory=list)
    pinned: bool
    wir_title_only: bool
    version: int
    created_at: datetime
    # When and by whom the text last changed; pinning is not an edit.
    edited_at: datetime
    edited_by: UUID | None = None
    creator: AuthorSummary
    editor: AuthorSummary | None = None
    capabilities: ResourceCapabilities


class TrashedSharedNote(ApiModel):
    """Enough to recognise a deleted note; its text stays out until it is back."""

    id: UUID
    title: str
    deleted_at: datetime
    # When it goes for good.
    purge_at: datetime


class SharedNoteTrash(ApiModel):
    items: list[TrashedSharedNote]


class SharedNotePage(ApiModel):
    items: list[SharedNoteDetail]
    next_cursor: str | None
    has_more: bool


def shared_note_details(
    session: DbSession, notes: list[SharedNote], viewer_id: UUID
) -> list[SharedNoteDetail]:
    """Resolve authors in one batch for any canonical presentation of notes."""
    account_ids = {note.owner_id for note in notes}
    account_ids.update(note.edited_by for note in notes if note.edited_by is not None)
    authors = resolve_author_summaries(session, account_ids)
    return [
        SharedNoteDetail(
            id=note.id,
            space_id=note.space_id,
            created_by=note.owner_id,
            title=note.payload.title,
            body=note.payload.body,
            blocks=block_views(note.payload.blocks, service.note_author(viewer_id, note.owner_id)),
            color=note.payload.color,
            tags=note.payload.tags,
            pinned=note.pinned,
            wir_title_only=note.wir_title_only,
            version=note.version,
            created_at=note.created_at,
            edited_at=note.edited_at,
            edited_by=note.edited_by,
            creator=authors[note.owner_id],
            editor=authors.get(note.edited_by) if note.edited_by is not None else None,
            capabilities=ResourceCapabilities(can_edit=True, can_delete=True, can_comment=False),
        )
        for note in notes
    ]


def shared_note_detail(session: DbSession, note: SharedNote, viewer_id: UUID) -> SharedNoteDetail:
    return shared_note_details(session, [note], viewer_id)[0]


@router.post(
    "/spaces/{spaceId}/shared-notes",
    response_model=SharedNoteDetail,
    status_code=status.HTTP_201_CREATED,
    operation_id="createSharedNote",
    responses={201: {"headers": ETAG_HEADERS}, **problem_responses(401, 404, 422)},
)
def create_shared_note(
    authorization: Authorization,
    session: DbSession,
    response: Response,
    body: SharedNoteCreate,
) -> SharedNoteDetail:
    note = service.create_note(
        session,
        authorization,
        title=body.title,
        body=body.body,
        blocks=stored_blocks(body.blocks, NoteAuthor.OWNER),
        pinned=body.pinned,
        color=body.color,
        tags=body.tags,
    )
    response.headers["ETag"] = etag_for(note.version)
    return shared_note_detail(session, note, authorization.account_id)


@router.get(
    "/spaces/{spaceId}/shared-notes",
    response_model=SharedNotePage,
    operation_id="listSharedNotes",
    responses=problem_responses(400, 401, 404, 422),
)
def list_shared_notes(
    authorization: Authorization,
    session: DbSession,
    cursor: Annotated[str | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    pinned: Annotated[
        bool | None,
        Query(description="Return only pinned (true) or only unpinned (false) notes."),
    ] = None,
    ids: Annotated[
        list[UUID] | None,
        Query(
            max_length=50,
            description="Return only these notes, so several known notes need one request.",
        ),
    ] = None,
) -> SharedNotePage:
    page = service.list_notes(
        session, authorization, cursor=cursor, limit=limit, pinned=pinned, ids=ids
    )
    return SharedNotePage(
        items=shared_note_details(session, page.items, authorization.account_id),
        next_cursor=page.next_cursor,
        has_more=page.has_more,
    )


@router.get(
    "/spaces/{spaceId}/shared-notes/trash",
    response_model=SharedNoteTrash,
    operation_id="listSharedNoteTrash",
    responses=problem_responses(401, 404),
)
def list_shared_note_trash(
    authorization: Authorization, session: DbSession, response: Response
) -> SharedNoteTrash:
    response.headers["Cache-Control"] = "private, no-store"
    return SharedNoteTrash(
        items=[
            TrashedSharedNote(
                id=note.id,
                title=service.trash_title(note),
                deleted_at=note.deleted_at,
                purge_at=note.deleted_at + TRASH_RETENTION,
            )
            for note in service.list_trash(session, authorization)
            if note.deleted_at is not None
        ]
    )


@router.post(
    "/spaces/{spaceId}/shared-notes/{sharedNoteId}/restore",
    response_model=SharedNoteDetail,
    operation_id="restoreSharedNote",
    responses={200: {"headers": ETAG_HEADERS}, **problem_responses(401, 404)},
)
def restore_shared_note(
    authorization: Authorization,
    session: DbSession,
    response: Response,
    note_id: Annotated[str, Path(alias="sharedNoteId")],
) -> SharedNoteDetail:
    note = service.restore_note(session, authorization, note_id)
    response.headers["ETag"] = etag_for(note.version)
    return shared_note_detail(session, note, authorization.account_id)


@router.get(
    "/spaces/{spaceId}/shared-notes/{sharedNoteId}",
    response_model=SharedNoteDetail,
    operation_id="getSharedNote",
    responses={200: {"headers": ETAG_HEADERS}, **problem_responses(401, 404)},
)
def get_shared_note(
    authorization: Authorization,
    session: DbSession,
    response: Response,
    note_id: Annotated[str, Path(alias="sharedNoteId")],
) -> SharedNoteDetail:
    note = service.get_note(session, authorization, note_id)
    response.headers["ETag"] = etag_for(note.version)
    return shared_note_detail(session, note, authorization.account_id)


@router.patch(
    "/spaces/{spaceId}/shared-notes/{sharedNoteId}",
    response_model=SharedNoteDetail,
    operation_id="updateSharedNote",
    responses={200: {"headers": ETAG_HEADERS}, **problem_responses(401, 404, 409, 422)},
)
def update_shared_note(
    authorization: Authorization,
    session: DbSession,
    response: Response,
    body: SharedNoteUpdate,
    expected_version: IfMatchVersion,
    note_id: Annotated[str, Path(alias="sharedNoteId")],
) -> SharedNoteDetail:
    blocks = None
    if body.blocks is not None:
        owner_id = service.get_note(session, authorization, note_id).owner_id
        writer = service.note_author(authorization.account_id, owner_id)
        blocks = stored_blocks(body.blocks, writer)
    note = service.update_note(
        session,
        authorization,
        note_id,
        expected_version=expected_version,
        changed_fields=frozenset(body.model_fields_set),
        title=body.title,
        body=body.body,
        blocks=blocks,
        color=body.color,
        tags=body.tags,
    )
    response.headers["ETag"] = etag_for(note.version)
    return shared_note_detail(session, note, authorization.account_id)


@router.put(
    "/spaces/{spaceId}/shared-notes/{sharedNoteId}/presentation",
    response_model=SharedNoteDetail,
    operation_id="setSharedNotePresentation",
    responses={200: {"headers": ETAG_HEADERS}, **problem_responses(401, 404, 422)},
)
def set_shared_note_presentation(
    authorization: Authorization,
    session: DbSession,
    response: Response,
    body: SharedNotePresentation,
    note_id: Annotated[str, Path(alias="sharedNoteId")],
) -> SharedNoteDetail:
    note = service.set_presentation(
        session,
        authorization,
        note_id,
        pinned=body.pinned,
        wir_title_only=body.wir_title_only,
    )
    response.headers["ETag"] = etag_for(note.version)
    return shared_note_detail(session, note, authorization.account_id)


@router.put(
    "/spaces/{spaceId}/shared-notes/{sharedNoteId}/checkboxes/{checkboxId}",
    response_model=SharedNoteDetail,
    operation_id="setSharedNoteCheckbox",
    responses={200: {"headers": ETAG_HEADERS}, **problem_responses(401, 404, 422)},
)
def set_shared_note_checkbox(
    authorization: Authorization,
    session: DbSession,
    response: Response,
    body: SharedNoteCheckbox,
    note_id: Annotated[str, Path(alias="sharedNoteId")],
    checkbox_id: Annotated[CheckboxId, Path(alias="checkboxId")],
) -> SharedNoteDetail:
    note = service.set_checkbox(session, authorization, note_id, checkbox_id, checked=body.checked)
    response.headers["ETag"] = etag_for(note.version)
    return shared_note_detail(session, note, authorization.account_id)


@router.delete(
    "/spaces/{spaceId}/shared-notes/{sharedNoteId}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    operation_id="deleteSharedNote",
    responses=problem_responses(401, 404, 409, 422),
)
def delete_shared_note(
    authorization: Authorization,
    session: DbSession,
    expected_version: IfMatchVersion,
    note_id: Annotated[str, Path(alias="sharedNoteId")],
) -> Response:
    service.delete_note(session, authorization, note_id, expected_version=expected_version)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
