"""Domain logic for M3 places.

Two aspects distinguish this service from Wish and Plan.

**Coordinates.** They are sensitive content but, under M3-D06, are stored as
typed columns. This service therefore performs validation and quantization,
not enrichment. There is no geocoding, provider call, or derivation from
address to coordinates or vice versa. A place knows exactly what someone
entered.

**No deduplication.** Every create request produces a new place, even with
the same name and coordinates (M3-D07). Merging two places without a request
would be an unsolicited data mutation and one that cannot be reversed reliably;
``eimir.places.merge`` acts only on an explicit choice. The one
exception is the automatic photo Place, which reuses a nearby Place instead of
calling this function (see ``eimir.attachments.photo_locations.bind``).

The canonical lock order in the M3 core begins with `Place`. A place is
therefore always locked before any Plan or Chapter that references it.
"""

from __future__ import annotations

import unicodedata
from dataclasses import dataclass, replace
from datetime import UTC, datetime
from decimal import Decimal, InvalidOperation
from typing import Any, Literal
from uuid import UUID

from sqlalchemy import and_, or_, select, update
from sqlalchemy.orm import Session
from sqlalchemy.orm.exc import StaleDataError

from eimir.authorization import (
    AuthorizationContext,
    readable,
    require_readable,
    require_writable_locked,
)
from eimir.core import cursor as cursor_codec
from eimir.core.errors import ConflictError, ErrorCode, ValidationError
from eimir.domain.events import DomainEvent, EventType, PublicEventPayload
from eimir.outbox import service as outbox_service
from eimir.places.address import AddressParts, compose_address
from eimir.places.models import (
    COORDINATE_PLACES,
    LATITUDE_LIMIT,
    LONGITUDE_LIMIT,
    Place,
    PlacePayload,
    shared_privacy,
)

_PLACE_SUBJECT_TYPE = "place"

PLACE_NAME_REQUIRED = "PLACE_NAME_REQUIRED"
PLACE_COORDINATE_PAIR_REQUIRED = "PLACE_COORDINATE_PAIR_REQUIRED"
PLACE_LATITUDE_INVALID = "PLACE_LATITUDE_INVALID"
PLACE_LONGITUDE_INVALID = "PLACE_LONGITUDE_INVALID"
PLACE_ADDRESS_AMBIGUOUS = "PLACE_ADDRESS_AMBIGUOUS"

ADDRESS_PART_FIELDS = frozenset({"street", "postal_code", "city"})

_QUANTUM = Decimal(1).scaleb(-COORDINATE_PLACES)


@dataclass(frozen=True)
class PlacePageResult:
    items: list[Place]
    next_cursor: str | None
    has_more: bool


@dataclass(frozen=True)
class Coordinates:
    latitude: Decimal | None
    longitude: Decimal | None


def _normalize_name(value: str) -> str:
    cleaned = value.strip()
    if not cleaned:
        raise ValidationError("Place name must not be blank.", PLACE_NAME_REQUIRED)
    return cleaned


def _clean_part(value: str | None) -> str | None:
    """One line without surrounding space; blank is absent."""
    return " ".join(value.split()) or None if value is not None else None


def _reject_ambiguous_address(fields: frozenset[str]) -> None:
    """Text and parts describe the same thing; one request writes one of them."""
    if "address" in fields and ADDRESS_PART_FIELDS & fields:
        raise ValidationError(
            "Send either the address or its parts.",
            PLACE_ADDRESS_AMBIGUOUS,
        )


def _quantize(value: float | Decimal, *, limit: Decimal, code: str) -> Decimal:
    """Quantize a coordinate to the persisted precision.

    Construct through `str` rather than directly from a float:
    `Decimal(52.520008)` carries the binary rounding error while
    `Decimal("52.520008")` does not.

    Values are deliberately quantized rather than rejected for excess decimal
    places. A client receiving sixteen decimal places from a sensor has done
    nothing wrong; six of them are persisted (M3-D06).
    """
    try:
        exact = Decimal(str(value))
    except InvalidOperation as error:
        raise ValidationError("Coordinate is not a number.", code) from error
    if not exact.is_finite() or abs(exact) > limit:
        raise ValidationError("Coordinate is out of range.", code)
    quantized = exact.quantize(_QUANTUM)
    if abs(quantized) > limit:
        # Quantization itself must not cross the boundary.
        raise ValidationError("Coordinate is out of range.", code)
    return quantized


def normalize_coordinates(
    latitude: float | Decimal | None,
    longitude: float | Decimal | None,
) -> Coordinates:
    """Require both coordinates or neither, with each in range (M3-D06)."""
    if (latitude is None) != (longitude is None):
        raise ValidationError(
            "Latitude and longitude must be given together.",
            PLACE_COORDINATE_PAIR_REQUIRED,
        )
    if latitude is None or longitude is None:
        return Coordinates(latitude=None, longitude=None)
    return Coordinates(
        latitude=_quantize(latitude, limit=LATITUDE_LIMIT, code=PLACE_LATITUDE_INVALID),
        longitude=_quantize(longitude, limit=LONGITUDE_LIMIT, code=PLACE_LONGITUDE_INVALID),
    )


def _flush(session: Session) -> None:
    try:
        session.flush()
    except StaleDataError as error:
        raise ConflictError(
            "The resource was changed since it was loaded.",
            ErrorCode.RESOURCE_VERSION_CONFLICT,
        ) from error


def _ensure_expected_version(place: Place, expected_version: int) -> None:
    if place.version != expected_version:
        raise ConflictError(
            "The resource was changed since it was loaded.",
            ErrorCode.RESOURCE_VERSION_CONFLICT,
        )


def _record(session: Session, place: Place, actor_id: UUID, event_type: EventType) -> None:
    """Record an event without name, address, or coordinates (M3-D28).

    The event contract already limits payloads to the `PublicEventPayload`
    allowlist. The note remains explicit here because a place is exactly the
    kind of information that can otherwise persist in logs for years.
    """
    outbox_service.record(
        session,
        DomainEvent(
            type=event_type,
            space_id=place.space_id,
            actor_id=actor_id,
            subject_type=_PLACE_SUBJECT_TYPE,
            subject_id=place.id,
            resource_version=place.version,
            payload=PublicEventPayload(),
        ),
    )


def create_place(
    session: Session,
    context: AuthorizationContext,
    *,
    name: str,
    description: str | None,
    address: str | None,
    latitude: float | Decimal | None,
    longitude: float | Decimal | None,
    street: str | None = None,
    postal_code: str | None = None,
    city: str | None = None,
) -> Place:
    parts = AddressParts(_clean_part(street), _clean_part(postal_code), _clean_part(city))
    if parts != AddressParts():
        if address is not None:
            _reject_ambiguous_address(frozenset({"address", "street"}))
        address = compose_address(parts)
    coordinates = normalize_coordinates(latitude, longitude)
    place = Place(
        space_id=context.space_id,
        owner_id=context.account_id,
        privacy_class=shared_privacy(),
        has_coordinates=coordinates.latitude is not None,
        payload=PlacePayload(
            name=_normalize_name(name),
            description=description,
            address=address,
            street=parts.street,
            postal_code=parts.postal_code,
            city=parts.city,
            latitude=coordinates.latitude,
            longitude=coordinates.longitude,
        ),
    )
    session.add(place)
    _flush(session)
    _record(session, place, context.account_id, EventType.PLACE_CREATED)
    _flush(session)
    return place


def get_place(
    session: Session,
    context: AuthorizationContext,
    place_id: UUID | str,
) -> Place:
    return require_readable(session, Place, context, place_id)


def update_place(
    session: Session,
    context: AuthorizationContext,
    place_id: UUID | str,
    *,
    expected_version: int,
    changed_fields: frozenset[str],
    name: str | None,
    description: str | None,
    address: str | None,
    latitude: float | Decimal | None,
    longitude: float | Decimal | None,
    archived: bool | None = None,
    street: str | None = None,
    postal_code: str | None = None,
    city: str | None = None,
) -> Place:
    """Apply a correction to a place.

    Coordinates are treated as a pair even for PATCH: touching one means
    changing both. Sending only `latitude` must not create the half-coordinate
    state that the invariant explicitly prevents.
    """
    _reject_ambiguous_address(changed_fields)
    place = require_writable_locked(session, Place, context, place_id)
    _ensure_expected_version(place, expected_version)

    if changed_fields - {"archived"}:
        from eimir.db.locks import lock_subject
        from eimir.relations.models import PlaceHeartMoment, PlaceMemory

        for relation, target_column in (
            (PlaceMemory, "memory_id"),
            (PlaceHeartMoment, "heart_moment_id"),
        ):
            table = relation.__table__
            identifiers = (
                session.execute(select(table.c[target_column]).where(table.c.place_id == place.id))
                .scalars()
                .all()
            )
            for target_id in sorted(identifiers, key=str):
                lock_subject(session, "photo-place-target", str(target_id))
            session.execute(
                update(relation).where(table.c.place_id == place.id).values(photo_generated=False)
            )

    # Read through the properties: a legacy row still has the pair in its columns.
    next_latitude, next_longitude = place.latitude, place.longitude
    coordinates_touched = bool({"latitude", "longitude"} & changed_fields)
    if coordinates_touched:
        coordinates = normalize_coordinates(
            latitude if "latitude" in changed_fields else next_latitude,
            longitude if "longitude" in changed_fields else next_longitude,
        )
        next_latitude, next_longitude = coordinates.latitude, coordinates.longitude

    next_name = place.payload.name
    next_description = place.payload.description
    next_address = place.payload.address
    next_parts = AddressParts(place.payload.street, place.payload.postal_code, place.payload.city)
    if "name" in changed_fields:
        assert name is not None
        next_name = _normalize_name(name)
    if "description" in changed_fields:
        next_description = description
    if "address" in changed_fields:
        next_address = address
        next_parts = AddressParts()
    part_changes = ADDRESS_PART_FIELDS & changed_fields
    if part_changes:
        supplied = {"street": street, "postal_code": postal_code, "city": city}
        # A part that was only recognized in the text so far must survive an
        # edit of its neighbor.
        next_parts = replace(
            place.payload.address_parts,
            **{field: _clean_part(supplied[field]) for field in part_changes},
        )
        next_address = compose_address(next_parts)

    if (
        {"name", "description", "address", "latitude", "longitude"} | ADDRESS_PART_FIELDS
    ) & changed_fields:
        # Any content write also takes a legacy row's coordinates out of its
        # plain columns; the payload is their only home from here on.
        place.payload = PlacePayload(
            name=next_name,
            description=next_description,
            address=next_address,
            street=next_parts.street,
            postal_code=next_parts.postal_code,
            city=next_parts.city,
            geocoding_source=(
                place.payload.geocoding_source if next_address == place.payload.address else None
            ),
            latitude=next_latitude,
            longitude=next_longitude,
        )
        place.legacy_latitude = None
        place.legacy_longitude = None
        place.has_coordinates = next_latitude is not None

    if "archived" in changed_fields:
        assert archived is not None
        place.archived = archived

    _flush(session)
    _record(session, place, context.account_id, EventType.PLACE_UPDATED)
    _flush(session)
    return place


def delete_place(
    session: Session,
    context: AuthorizationContext,
    place_id: UUID | str,
    *,
    expected_version: int,
) -> None:
    """Remove the place and detach direct Plan/Chapter references versionedly.

    Referencing domain objects remain. The service clears their canonical
    `place_id` fields before the Place is deleted so each object's version
    reflects the change. Foreign-key `SET NULL` remains defense in depth for
    code paths outside the normal service boundary.
    """
    from eimir.chapters import service as chapter_service
    from eimir.plans import service as plan_service

    place = require_writable_locked(session, Place, context, place_id)
    _ensure_expected_version(place, expected_version)

    actor_id = context.account_id
    plan_service.detach_place(session, place, actor_id)
    chapter_service.detach_place(session, place, actor_id)

    session.delete(place)
    _flush(session)
    _record(session, place, actor_id, EventType.PLACE_DELETED)
    _flush(session)


def _cursor_binding(
    context: AuthorizationContext,
    related_to: tuple[str, UUID] | None = None,
    scope: str = "ALL",
) -> dict[str, Any]:
    binding = {"collection": "places", "spaceId": str(context.space_id)}
    if related_to is not None:
        binding.update(targetType=related_to[0], targetId=str(related_to[1]))
    if scope != "ALL":
        binding["scope"] = scope
    return binding


def _encode_cursor(
    *,
    context: AuthorizationContext,
    created_at: datetime,
    place_id: UUID,
    related_to: tuple[str, UUID] | None = None,
    scope: str = "ALL",
) -> str:
    return cursor_codec.encode(
        binding=_cursor_binding(context, related_to, scope),
        position={
            "createdAt": created_at.astimezone(UTC).isoformat().replace("+00:00", "Z"),
            "id": str(place_id),
        },
    )


def _decode_cursor(
    token: str,
    *,
    context: AuthorizationContext,
    related_to: tuple[str, UUID] | None = None,
    scope: str = "ALL",
) -> tuple[datetime, UUID]:
    position = cursor_codec.decode(token, binding=_cursor_binding(context, related_to, scope))
    created_raw = position.get("createdAt")
    place_raw = position.get("id")
    if not isinstance(created_raw, str) or not isinstance(place_raw, str):
        raise cursor_codec.invalid_cursor()
    try:
        created_at = datetime.fromisoformat(created_raw.replace("Z", "+00:00"))
        place_id = UUID(place_raw)
    except ValueError as error:
        raise cursor_codec.invalid_cursor() from error
    if created_at.tzinfo is None:
        raise cursor_codec.invalid_cursor()
    return created_at.astimezone(UTC), place_id


def list_places(
    session: Session,
    context: AuthorizationContext,
    *,
    cursor: str | None,
    limit: int,
    related_to: tuple[str, UUID] | None = None,
    order: Literal["NEWEST", "NAME"] = "NAME",
    scope: Literal["ACTIVE", "ARCHIVED", "ALL"] = "ALL",
) -> PlacePageResult:
    """Return the requested authorized lifecycle scope and order.

    Every unqualified consumer sorts decrypted names within the tenant boundary.
    A historical consumer can explicitly request NEWEST without changing names.

    There is no proximity filter, radius, or distance ordering: that would be
    a geospatial query and needs a deliberate later scope with an appropriate
    index. There is also no name filter because the name is behind the
    ProtectedPayload boundary.
    """
    statement = readable(Place, context)
    if related_to is not None:
        from eimir.relations import service as relations

        kind = relations.kind_for(related_to[0])
        if kind not in (relations.PLACE_MEMORIES, relations.PLACE_HEART_MOMENTS):
            raise relations.target_not_found()
        relations._require_relatable_target(session, context, kind, related_to[1])
        table = kind.relation.__table__
        statement = statement.join(table, table.c.place_id == Place.id).where(
            table.c[kind.target_column] == related_to[1], table.c.space_id == context.space_id
        )
    if scope != "ALL":
        statement = statement.where(Place.archived.is_(scope == "ARCHIVED"))
    if order == "NAME":
        return _alphabetical_page(
            session,
            context,
            statement,
            cursor=cursor,
            limit=limit,
            related_to=related_to,
            scope=scope,
        )
    if cursor is not None:
        created_at, place_id = _decode_cursor(
            cursor, context=context, related_to=related_to, scope=scope
        )
        statement = statement.where(
            or_(
                Place.created_at < created_at,
                and_(Place.created_at == created_at, Place.id < place_id),
            )
        )

    statement = statement.order_by(Place.created_at.desc(), Place.id.desc()).limit(limit + 1)
    rows = list(session.execute(statement).scalars().all())
    has_more = len(rows) > limit
    items = rows[:limit]
    next_cursor = None
    if has_more and items:
        last = items[-1]
        next_cursor = _encode_cursor(
            context=context,
            created_at=last.created_at,
            place_id=last.id,
            related_to=related_to,
            scope=scope,
        )
    return PlacePageResult(items=items, next_cursor=next_cursor, has_more=has_more)


def _alphabetical_page(
    session: Session,
    context: AuthorizationContext,
    statement: Any,
    *,
    cursor: str | None,
    limit: int,
    related_to: tuple[str, UUID] | None,
    scope: str,
) -> PlacePageResult:
    """Sort authorized protected names in memory; never persist a plaintext index.

    Names remain encrypted at rest. The cursor contains only an authorized Place
    ID and the filter binding; the continuation key is resolved from that row.
    Newest-first consumers keep the existing indexed database pagination.
    """

    def key(place: Place) -> tuple[str, str]:
        name = unicodedata.normalize("NFKD", place.payload.name.casefold())
        return "".join(char for char in name if not unicodedata.combining(char)), str(place.id)

    binding = {**_cursor_binding(context, related_to, scope), "order": "NAME"}
    rows = sorted(session.scalars(statement).all(), key=key)
    if cursor is not None:
        position = cursor_codec.decode(cursor, binding=binding)
        anchor = next((place for place in rows if str(place.id) == position.get("id")), None)
        if anchor is None:
            raise cursor_codec.invalid_cursor()
        anchor_key = key(anchor)
        rows = [place for place in rows if key(place) > anchor_key]
    items = rows[:limit]
    has_more = len(rows) > limit
    next_cursor = (
        cursor_codec.encode(binding=binding, position={"id": str(items[-1].id)})
        if has_more and items
        else None
    )
    return PlacePageResult(items=items, next_cursor=next_cursor, has_more=has_more)


__all__ = [
    "Coordinates",
    "PlacePageResult",
    "create_place",
    "delete_place",
    "get_place",
    "list_places",
    "normalize_coordinates",
    "update_place",
]
