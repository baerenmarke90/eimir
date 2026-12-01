"""HTTP contract for M3 places.

Coordinates are sent as JSON numbers and stored internally as ``Decimal``.
Conversion passes through ``str`` so the binary representation of a float
does not shift the value at the final decimal place.
"""

from __future__ import annotations

from dataclasses import asdict
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Annotated, Literal, Self
from uuid import UUID

from fastapi import APIRouter, Path, Query, Response, status
from pydantic import ConfigDict, Field, field_validator, model_validator
from pydantic.json_schema import SkipJsonSchema

from eimir.api.authors import resolve_author_summaries, resolve_author_summary
from eimir.api.concurrency import IfMatchVersion, etag_for
from eimir.api.deps import Authorization, DbSession
from eimir.api.errors import problem_responses
from eimir.api.schema import ApiModel, AuthorSummary, ResourceCapabilities
from eimir.auth import rate_limit
from eimir.config import get_settings
from eimir.core.errors import ServiceUnavailableError
from eimir.core.ids import parse_id
from eimir.places import merge, overview, service
from eimir.places.address import split_address
from eimir.places.models import Place
from eimir.places.previews import PhotoKind, PlacePreview, linked_moments, previews
from eimir.places.similar import similar_places
from eimir.providers.photon import GeocodingUnavailableError
from eimir.providers.place_search import search_places
from eimir.relations.service import target_not_found

router = APIRouter(tags=["places"])


ETAG_HEADERS = {
    "ETag": {
        "description": "Resource version to use for the next If-Match write request.",
        "schema": {"type": "string"},
    }
}


def _as_number(value: Decimal | None) -> float | None:
    """Project a stored decimal coordinate as a JSON number.

    Six fractional digits with at most three integral digits are well within
    the range a double can round-trip accurately for this contract.
    """
    return None if value is None else float(value)


class PlaceCreate(ApiModel):
    model_config = ConfigDict(extra="forbid")

    name: str
    description: str | SkipJsonSchema[None] = None
    address: str | SkipJsonSchema[None] = None
    street: str | SkipJsonSchema[None] = Field(default=None, max_length=1000)
    postal_code: str | SkipJsonSchema[None] = Field(default=None, max_length=200)
    city: str | SkipJsonSchema[None] = Field(default=None, max_length=200)
    latitude: float | SkipJsonSchema[None] = None
    longitude: float | SkipJsonSchema[None] = None

    @field_validator("name")
    @classmethod
    def _name_not_blank(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("must not be blank")
        return cleaned

    @field_validator("description", "address", "street", "postal_code", "city")
    @classmethod
    def _text_not_null(cls, value: str | None) -> str:
        if value is None:
            raise ValueError("must not be null")
        return value


class PlaceUpdate(ApiModel):
    """Place correction payload.

    ``latitude`` and ``longitude`` may explicitly be ``null`` here, allowing a
    place to be reset to a name-only record. The service treats coordinates as
    a pair; sending only one results in ``PLACE_COORDINATE_PAIR_REQUIRED``.
    """

    model_config = ConfigDict(extra="forbid")

    name: str | SkipJsonSchema[None] = None
    description: str | None = None
    address: str | None = None
    street: str | None = Field(default=None, max_length=1000)
    postal_code: str | None = Field(default=None, max_length=200)
    city: str | None = Field(default=None, max_length=200)
    latitude: float | None = None
    longitude: float | None = None
    archived: bool | SkipJsonSchema[None] = None

    @model_validator(mode="after")
    def _validate_patch(self) -> Self:
        if not self.model_fields_set:
            raise ValueError("at least one field must be supplied")
        if "archived" in self.model_fields_set and self.archived is None:
            raise ValueError("archived must not be null")
        if "name" in self.model_fields_set:
            if self.name is None or not self.name.strip():
                raise ValueError("name must not be null or blank")
            self.name = self.name.strip()
        return self


class PlacePhoto(ApiModel):
    """The couple's own photo of a Place, read through its moment's media route."""

    kind: PhotoKind
    moment_id: UUID
    attachment_id: UUID
    has_thumbnail: bool
    title: str
    occurred_on: date


class PlaceDetail(ApiModel):
    id: UUID
    space_id: UUID
    created_by: UUID
    name: str
    description: str | None
    address: str | None
    street: str | None = None
    postal_code: str | None = None
    city: str | None = None
    geocoding_source: str | None = None
    archived: bool = False
    moment_count: int = 0
    """Shared moments here; only the detail read and write answers fill it."""
    preview: PlacePhoto | None = None
    """The couple's own photo; only the detail read and write answers fill it."""
    latitude: float | None
    longitude: float | None
    version: int
    created_at: datetime
    updated_at: datetime
    creator: AuthorSummary
    capabilities: ResourceCapabilities


class PlacePage(ApiModel):
    items: list[PlaceDetail]
    next_cursor: str | None
    has_more: bool


class PlaceMatchedMoment(ApiModel):
    """The linked moment a search found, when the Place itself did not match."""

    kind: overview.MomentKind
    title: str


class PlaceRecent(ApiModel):
    place_id: UUID
    name: str
    preview: PlacePhoto


class PlaceOverviewItem(ApiModel):
    place: PlaceDetail
    city: str | None
    """Heading of the city group; null for Places without a city."""
    matched_moment: PlaceMatchedMoment | None
    moment_count: int = 0
    latest_on: date | None = None
    preview: PlacePhoto | None = None


class PlaceOverviewPage(ApiModel):
    items: list[PlaceOverviewItem]
    grouped: bool
    total: int
    """Places in the scope, independent of the search."""
    cities: list[str]
    recent: list[PlaceRecent] = Field(default_factory=list)
    next_cursor: str | None
    has_more: bool


class PlaceMerge(ApiModel):
    """Everything of the other Place moves here; the other one is deleted."""

    model_config = ConfigDict(extra="forbid")

    other_place_id: UUID
    expected_other_version: int = Field(ge=1)


class SimilarPlaces(ApiModel):
    items: list[PlaceDetail]


class PlaceLookupRequest(ApiModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    query: str = Field(min_length=2, max_length=200)
    locale: str = Field(default="en", max_length=16)


class PlaceLookupCandidate(ApiModel):
    name: str
    address: str | None
    street: str | None = None
    postal_code: str | None = None
    city: str | None = None
    latitude: float
    longitude: float


class PlaceLookupResult(ApiModel):
    items: list[PlaceLookupCandidate]
    attribution: str = "© OpenStreetMap contributors"


@router.post(
    "/spaces/{spaceId}/places/lookup",
    response_model=PlaceLookupResult,
    operation_id="lookupPlaces",
    responses=problem_responses(401, 404, 422, 429, 503),
)
def lookup_places(
    authorization: Authorization,
    session: DbSession,
    body: PlaceLookupRequest,
    response: Response,
) -> PlaceLookupResult:
    """Search only on explicit user intent; never persist or log query content."""
    rate_limit.check(
        session,
        "place-map-search",
        str(authorization.account_id),
        rate_limit.Limit(attempts=30, window=timedelta(minutes=15)),
    )
    response.headers["Cache-Control"] = "private, no-store"
    try:
        candidates = search_places(get_settings().place_search_url, body.query, body.locale)
    except GeocodingUnavailableError:
        raise ServiceUnavailableError(
            "Place lookup is unavailable.", "PLACE_LOOKUP_UNAVAILABLE"
        ) from None
    return PlaceLookupResult(
        items=[
            PlaceLookupCandidate(
                name=item.name,
                address=item.address,
                **asdict(split_address(item.address)),
                latitude=float(item.position.latitude),
                longitude=float(item.position.longitude),
            )
            for item in candidates
            if item.position is not None
        ]
    )


def place_detail(
    session: DbSession,
    authorization: Authorization,
    place: Place,
    creator: AuthorSummary | None = None,
) -> PlaceDetail:
    if creator is None:
        creator = resolve_author_summary(session, place.owner_id, resource="Place creator")
    parts = place.payload.address_parts
    return PlaceDetail(
        id=place.id,
        space_id=place.space_id,
        created_by=place.owner_id,
        name=place.payload.name,
        description=place.payload.description,
        address=place.payload.address,
        street=parts.street,
        postal_code=parts.postal_code,
        city=parts.city,
        geocoding_source=place.payload.geocoding_source,
        archived=place.archived,
        latitude=_as_number(place.latitude),
        longitude=_as_number(place.longitude),
        version=place.version,
        created_at=place.created_at,
        updated_at=place.updated_at,
        creator=creator,
        capabilities=ResourceCapabilities(
            # M3-D01: a place belongs to the couple.
            can_edit=True,
            # A place can always be deleted; the service applies the
            # consequences defined by M3-D06 section 9.
            can_delete=True,
            can_comment=False,
        ),
    )


def _with_moments(session: DbSession, authorization: Authorization, place: Place) -> PlaceDetail:
    """The detail answer, including how the couple's moments present this Place."""
    linked = linked_moments(session, authorization, place.id)
    photos = previews(session, authorization, [place.id], linked)
    return place_detail(session, authorization, place).model_copy(
        update={
            "moment_count": len(linked.get(place.id, [])),
            "preview": place_photo(photos.get(place.id)),
        }
    )


@router.post(
    "/spaces/{spaceId}/places",
    response_model=PlaceDetail,
    status_code=status.HTTP_201_CREATED,
    operation_id="createPlace",
    responses={201: {"headers": ETAG_HEADERS}, **problem_responses(401, 404, 422)},
)
def create_place(
    authorization: Authorization,
    session: DbSession,
    response: Response,
    body: PlaceCreate,
) -> PlaceDetail:
    place = service.create_place(
        session,
        authorization,
        name=body.name,
        description=body.description,
        address=body.address,
        street=body.street,
        postal_code=body.postal_code,
        city=body.city,
        latitude=body.latitude,
        longitude=body.longitude,
    )
    response.headers["ETag"] = etag_for(place.version)
    return place_detail(session, authorization, place)


@router.get(
    "/spaces/{spaceId}/places",
    response_model=PlacePage,
    operation_id="listPlaces",
    responses=problem_responses(400, 401, 404, 422),
)
def list_places(
    authorization: Authorization,
    session: DbSession,
    cursor: Annotated[str | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    order: Annotated[Literal["NEWEST", "NAME"], Query()] = "NAME",
    scope: Annotated[Literal["ACTIVE", "ARCHIVED", "ALL"], Query()] = "ALL",
) -> PlacePage:
    page = service.list_places(
        session, authorization, cursor=cursor, limit=limit, order=order, scope=scope
    )
    creators = resolve_author_summaries(session, {place.owner_id for place in page.items})
    return PlacePage(
        items=[
            place_detail(session, authorization, place, creator=creators.get(place.owner_id))
            for place in page.items
        ],
        next_cursor=page.next_cursor,
        has_more=page.has_more,
    )


def place_photo(preview: PlacePreview | None) -> PlacePhoto | None:
    if preview is None:
        return None
    return PlacePhoto(
        kind=preview.kind,
        moment_id=preview.moment_id,
        attachment_id=preview.attachment_id,
        has_thumbnail=preview.has_thumbnail,
        title=preview.title,
        occurred_on=preview.day,
    )


@router.get(
    "/spaces/{spaceId}/places/overview",
    response_model=PlaceOverviewPage,
    operation_id="getPlacesOverview",
    responses=problem_responses(400, 401, 404, 422),
)
def get_places_overview(
    authorization: Authorization,
    session: DbSession,
    response: Response,
    q: Annotated[str | None, Query(max_length=200)] = None,
    cursor: Annotated[str | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    scope: Annotated[Literal["ACTIVE", "ARCHIVED", "ALL"], Query()] = "ACTIVE",
) -> PlaceOverviewPage:
    """Places grouped by city, or the ones a search finds."""
    page = overview.get_overview(
        session, authorization, scope=scope, query=q, cursor=cursor, limit=limit
    )
    response.headers["Cache-Control"] = "private, no-store"
    creators = resolve_author_summaries(session, {item.place.owner_id for item in page.items})
    return PlaceOverviewPage(
        items=[
            PlaceOverviewItem(
                place=place_detail(
                    session, authorization, item.place, creator=creators.get(item.place.owner_id)
                ),
                city=item.city,
                matched_moment=(
                    PlaceMatchedMoment(
                        kind=item.matched_moment.kind, title=item.matched_moment.title
                    )
                    if item.matched_moment is not None
                    else None
                ),
                moment_count=item.moment_count,
                latest_on=item.latest_on,
                preview=place_photo(item.preview),
            )
            for item in page.items
        ],
        grouped=page.grouped,
        total=page.total,
        cities=page.cities,
        recent=[
            PlaceRecent(place_id=item.place_id, name=item.name, preview=photo)
            for item in page.recent
            if (photo := place_photo(item.preview)) is not None
        ],
        next_cursor=page.next_cursor,
        has_more=page.next_cursor is not None,
    )


@router.get(
    "/spaces/{spaceId}/places/{placeId}",
    response_model=PlaceDetail,
    operation_id="getPlace",
    responses={200: {"headers": ETAG_HEADERS}, **problem_responses(401, 404)},
)
def get_place(
    authorization: Authorization,
    session: DbSession,
    response: Response,
    place_id: Annotated[str, Path(alias="placeId")],
) -> PlaceDetail:
    place = service.get_place(session, authorization, place_id)
    response.headers["ETag"] = etag_for(place.version)
    return _with_moments(session, authorization, place)


@router.patch(
    "/spaces/{spaceId}/places/{placeId}",
    response_model=PlaceDetail,
    operation_id="updatePlace",
    responses={200: {"headers": ETAG_HEADERS}, **problem_responses(401, 404, 409, 422)},
)
def update_place(
    authorization: Authorization,
    session: DbSession,
    response: Response,
    body: PlaceUpdate,
    expected_version: IfMatchVersion,
    place_id: Annotated[str, Path(alias="placeId")],
) -> PlaceDetail:
    place = service.update_place(
        session,
        authorization,
        place_id,
        expected_version=expected_version,
        changed_fields=frozenset(body.model_fields_set),
        name=body.name,
        description=body.description,
        address=body.address,
        street=body.street,
        postal_code=body.postal_code,
        city=body.city,
        latitude=body.latitude,
        longitude=body.longitude,
        archived=body.archived,
    )
    response.headers["ETag"] = etag_for(place.version)
    return _with_moments(session, authorization, place)


@router.delete(
    "/spaces/{spaceId}/places/{placeId}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    operation_id="deletePlace",
    responses=problem_responses(401, 404, 409, 422),
)
def delete_place(
    authorization: Authorization,
    session: DbSession,
    expected_version: IfMatchVersion,
    place_id: Annotated[str, Path(alias="placeId")],
) -> Response:
    service.delete_place(
        session,
        authorization,
        place_id,
        expected_version=expected_version,
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "/spaces/{spaceId}/places/{placeId}/similar",
    response_model=SimilarPlaces,
    operation_id="listSimilarPlaces",
    responses=problem_responses(401, 404),
)
def list_similar_places(
    authorization: Authorization,
    session: DbSession,
    response: Response,
    place_id: Annotated[str, Path(alias="placeId")],
) -> SimilarPlaces:
    """Likely duplicates, suggested only when someone asks to merge."""
    places = similar_places(session, authorization, place_id)
    creators = resolve_author_summaries(session, {place.owner_id for place in places})
    response.headers["Cache-Control"] = "private, no-store"
    return SimilarPlaces(
        items=[
            place_detail(session, authorization, place, creator=creators.get(place.owner_id))
            for place in places
        ]
    )


@router.post(
    "/spaces/{spaceId}/places/{placeId}/merge",
    response_model=PlaceDetail,
    operation_id="mergePlaces",
    responses={200: {"headers": ETAG_HEADERS}, **problem_responses(401, 404, 409, 422)},
)
def merge_places(
    authorization: Authorization,
    session: DbSession,
    response: Response,
    body: PlaceMerge,
    expected_version: IfMatchVersion,
    place_id: Annotated[str, Path(alias="placeId")],
) -> PlaceDetail:
    place = merge.merge_places(
        session,
        authorization,
        place_id,
        body.other_place_id,
        expected_version=expected_version,
        expected_other_version=body.expected_other_version,
    )
    response.headers["ETag"] = etag_for(place.version)
    return _with_moments(session, authorization, place)


@router.get(
    "/spaces/{spaceId}/moments/{kind}/{targetId}/places",
    response_model=PlacePage,
    operation_id="listMomentPlaces",
    responses=problem_responses(400, 401, 404, 422),
)
def list_moment_places(
    authorization: Authorization,
    session: DbSession,
    kind: Annotated[str, Path(pattern="^(memories|heart-moments|milestones)$")],
    target_id: Annotated[str, Path(alias="targetId")],
    cursor: Annotated[str | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
) -> PlacePage:
    parsed_target = parse_id(target_id)
    if parsed_target is None:
        raise target_not_found()
    page = service.list_places(
        session, authorization, cursor=cursor, limit=limit, related_to=(kind, parsed_target)
    )
    creators = resolve_author_summaries(session, {place.owner_id for place in page.items})
    return PlacePage(
        items=[
            place_detail(session, authorization, place, creators.get(place.owner_id))
            for place in page.items
        ],
        next_cursor=page.next_cursor,
        has_more=page.has_more,
    )
