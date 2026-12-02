"""Search of the shared lists overview: a part of a list title or of an entry.

Separate from the global Search (``eimir.search``) on purpose: that one ranks
whole words over many kinds, while the overview needs a part of a word, the
lists themselves with the entries that match, the overview's status filter and
its order. Both follow the same rule for protected content: authorization is
decided in SQL, only then are payloads decrypted and matched here. The cost is
linear in the couple's own lists; the answer is one bounded page.
"""

from __future__ import annotations

import hashlib
import hmac
import unicodedata
from collections import defaultdict
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from eimir.authorization import AuthorizationContext, readable
from eimir.collections.models import Collection, CollectionItem
from eimir.collections.service import CollectionScope
from eimir.config import get_settings
from eimir.core import cursor as cursor_codec
from eimir.core.errors import ValidationError

COLLECTION_SEARCH_QUERY_INVALID = "COLLECTION_SEARCH_QUERY_INVALID"

# Technical bounds, not product limits.
QUERY_MAX_LENGTH = 200
DEFAULT_LIMIT = 20
MAX_LIMIT = 50


@dataclass(frozen=True)
class CollectionSearchMatch:
    collection: Collection
    matched_item_ids: list[UUID]


@dataclass(frozen=True)
class CollectionSearchPage:
    items: list[CollectionSearchMatch]
    next_cursor: str | None
    matched_collection_count: int
    matched_item_count: int
    elsewhere_collection_count: int
    """Lists that match outside the requested status."""


def fold(value: str) -> str:
    """Compare without case and accents, like the search of Plans and Wishes."""
    decomposed = unicodedata.normalize("NFKD", value)
    plain = "".join(char for char in decomposed if not unicodedata.category(char).startswith("M"))
    return plain.lower().replace("ß", "ss")


def _needle(query: str) -> str:
    needle = fold(query).strip()
    if not needle or len(query) > QUERY_MAX_LENGTH:
        raise ValidationError(
            f"The query must contain between 1 and {QUERY_MAX_LENGTH} searchable characters.",
            COLLECTION_SEARCH_QUERY_INVALID,
        )
    return needle


def _cursor_binding(
    context: AuthorizationContext, needle: str, scope: CollectionScope
) -> dict[str, Any]:
    # A cursor is readable, so it carries a keyed digest instead of the query.
    digest = hmac.new(
        get_settings().cursor_signing_secret, needle.encode("utf-8"), hashlib.sha256
    ).hexdigest()
    return {
        "collection": "collection-search",
        "spaceId": str(context.space_id),
        "scope": scope.value,
        "query": digest,
    }


def _encode_cursor(binding: dict[str, Any], created_at: datetime, collection_id: UUID) -> str:
    return cursor_codec.encode(
        binding=binding,
        position={
            "createdAt": created_at.astimezone(UTC).isoformat().replace("+00:00", "Z"),
            "id": str(collection_id),
        },
    )


def _decode_cursor(token: str, binding: dict[str, Any]) -> tuple[datetime, UUID]:
    position = cursor_codec.decode(token, binding=binding)
    try:
        created_at = datetime.fromisoformat(str(position.get("createdAt")).replace("Z", "+00:00"))
        collection_id = UUID(str(position.get("id")))
    except ValueError as error:
        raise cursor_codec.invalid_cursor() from error
    if created_at.tzinfo is None:
        raise cursor_codec.invalid_cursor()
    return created_at.astimezone(UTC), collection_id


def search_collections(
    session: Session,
    context: AuthorizationContext,
    *,
    query: str,
    scope: CollectionScope = CollectionScope.ALL,
    cursor: str | None = None,
    limit: int = DEFAULT_LIMIT,
) -> CollectionSearchPage:
    """Return one page of the lists whose title or entries contain ``query``."""
    needle = _needle(query)
    binding = _cursor_binding(context, needle, scope)
    position = _decode_cursor(cursor, binding) if cursor is not None else None

    visible = readable(Collection, context)
    matched_items: defaultdict[UUID, list[UUID]] = defaultdict(list)
    with_items: set[UUID] = set()
    with_open_items: set[UUID] = set()
    entries = (
        select(
            CollectionItem.collection_id,
            CollectionItem.id,
            CollectionItem.completed,
            CollectionItem.payload,
        )
        .where(CollectionItem.collection_id.in_(visible.with_only_columns(Collection.id)))
        .order_by(CollectionItem.collection_id, CollectionItem.position, CollectionItem.id)
        .execution_options(yield_per=256)
    )
    with session.execute(entries) as item_rows:
        for collection_id, item_id, completed, item_payload in item_rows.tuples():
            with_items.add(collection_id)
            if not completed:
                with_open_items.add(collection_id)
            if needle in fold(item_payload.title):
                matched_items[collection_id].append(item_id)

    in_scope: list[tuple[datetime, UUID]] = []
    elsewhere = 0
    roots = (
        visible.with_only_columns(Collection.id, Collection.created_at, Collection.payload)
        .order_by(Collection.created_at.desc(), Collection.id.desc())
        .execution_options(yield_per=256)
    )
    with session.execute(roots) as root_rows:
        for collection_id, created_at, payload in root_rows.tuples():
            if collection_id not in matched_items and needle not in fold(payload.title):
                continue
            # The same rule as the overview: completed means entries, none open.
            done = collection_id in with_items and collection_id not in with_open_items
            if scope is CollectionScope.ALL or done == (scope is CollectionScope.COMPLETED):
                in_scope.append((created_at, collection_id))
            else:
                elsewhere += 1

    remaining = [key for key in in_scope if position is None or key < position]
    page = remaining[:limit]
    ids = [collection_id for _, collection_id in page]
    # Load through the guard again instead of carrying decrypted rows along.
    loaded = {
        row.id: row
        for row in session.execute(visible.where(Collection.id.in_(ids))).scalars().all()
    }
    return CollectionSearchPage(
        items=[
            CollectionSearchMatch(
                collection=loaded[collection_id],
                matched_item_ids=matched_items.get(collection_id, []),
            )
            for collection_id in ids
            if collection_id in loaded
        ],
        next_cursor=_encode_cursor(binding, *page[-1]) if len(remaining) > limit else None,
        matched_collection_count=len(in_scope),
        matched_item_count=sum(
            len(matched_items.get(collection_id, ())) for _, collection_id in in_scope
        ),
        elsewhere_collection_count=elsewhere,
    )
