"""Readable Place addresses and their parts (#2388).

``address`` stays the one readable text every consumer shows. The parts are
what a person edits and what the overview groups by. Splitting is a
presentation aid for text that has no stored parts: it never drops a
character, infers nothing from coordinates and calls no provider.
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass

# A postal code followed by a city: four to six digits, optionally with the
# country prefix or the two letters some countries add.
_POSTAL_CITY = re.compile(r"^((?:[A-Z]{1,2}-)?\d{4,6}(?: [A-Z]{2}(?= ))?) (\D.*)$")


@dataclass(frozen=True)
class AddressParts:
    street: str | None = None
    postal_code: str | None = None
    city: str | None = None


def split_address(address: str | None) -> AddressParts:
    """Recognize the parts of a readable address.

    The last comma-separated segment is the city, without its postal code. Text
    that cannot be recognized stays completely in the street part.
    """
    text = (address or "").strip()
    if not text:
        return AddressParts()
    street, separator, last = text.rpartition(", ")
    segment = last if separator else text
    match = _POSTAL_CITY.match(segment)
    if match is not None:
        return AddressParts(street or None, match.group(1), match.group(2))
    if any(char.isdigit() for char in segment) or "\n" in segment:
        return AddressParts(street=text)
    return AddressParts(street or None, None, segment)


def compose_address(parts: AddressParts) -> str | None:
    """Join the parts in the format the place provider uses."""
    locality = " ".join(value for value in (parts.postal_code, parts.city) if value)
    return ", ".join(value for value in (parts.street, locality) if value) or None


def fold(value: str) -> str:
    """Comparison form: no case, no accents, single spaces."""
    normalized = unicodedata.normalize("NFKD", value.casefold())
    return " ".join("".join(char for char in normalized if not unicodedata.combining(char)).split())


# The abbreviation of Sankt and Saint before a name: "St. Wendel", "St Ives".
_SAINT = re.compile(r"\b(?:st\.?|sankt|saint)(?=\s)")


def fold_city(value: str) -> str:
    """Comparison form of a city: one key for the spellings of Sankt."""
    return _SAINT.sub("sankt", fold(re.sub(r"(?i)\bst\.(?=\S)", "st. ", value)))


__all__ = ["AddressParts", "compose_address", "fold", "fold_city", "split_address"]
