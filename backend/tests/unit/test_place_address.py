"""Address parts: splitting readable text, composing it, folding cities."""

from __future__ import annotations

import pytest

from eimir.places.address import (
    AddressParts,
    compose_address,
    fold,
    fold_city,
    split_address,
)


@pytest.mark.parametrize(
    ("text", "street", "postal_code", "city"),
    [
        ("Auenweg 173, 51063 Koeln", "Auenweg 173", "51063", "Koeln"),
        ("Sankt Wendel", None, None, "Sankt Wendel"),
        ("51063 Koeln", None, "51063", "Koeln"),
        ("Main Street 5", "Main Street 5", None, None),
        (
            "Hall B, Main Street 5, 12345 Springfield",
            "Hall B, Main Street 5",
            "12345",
            "Springfield",
        ),
        ("Duinweg, Texel", "Duinweg", None, "Texel"),
        ("Damrak 1, 1012 AB Amsterdam", "Damrak 1", "1012 AB", "Amsterdam"),
        ("Street, 12345", "Street, 12345", None, None),
        ("1 Infinite Loop", "1 Infinite Loop", None, None),
        ("Street 5, Building 7", "Street 5, Building 7", None, None),
    ],
)
def test_splits_readable_text(
    text: str, street: str | None, postal_code: str | None, city: str | None
) -> None:
    assert split_address(text) == AddressParts(street, postal_code, city)


@pytest.mark.parametrize("text", [None, "", "   "])
def test_nothing_to_split(text: str | None) -> None:
    assert split_address(text) == AddressParts(None, None, None)


@pytest.mark.parametrize(
    "text",
    [
        "Auenweg 173, 51063 Koeln",
        "Sankt Wendel",
        "51063 Koeln",
        "Damrak 1, 1012 AB Amsterdam",
        "Street, 12345",
        "1 Infinite Loop",
    ],
)
def test_composing_restores_the_text(text: str) -> None:
    assert compose_address(split_address(text)) == text


def test_no_text_is_lost_for_unusual_addresses() -> None:
    text = "c/o Someone\nThe Old Mill 3"
    assert compose_address(split_address(text)) == text


def test_composing_nothing_is_absent() -> None:
    assert compose_address(AddressParts(None, None, None)) is None


def test_fold_ignores_case_accents_and_spacing() -> None:
    assert fold("  KÖLN ") == fold("Koln") == "koln"
    assert fold("Sankt   Wendel") == "sankt wendel"


@pytest.mark.parametrize(
    "spelling",
    ["Sankt Wendel", "St. Wendel", "St Wendel", "ST. WENDEL", "St.Wendel", " sankt  wendel "],
)
def test_the_spellings_of_sankt_are_one_city(spelling: str) -> None:
    assert fold_city(spelling) == "sankt wendel"


@pytest.mark.parametrize("city", ["Stuttgart", "Rastatt", "Bad Vöslau", "West", "Ost Berlin"])
def test_other_cities_are_untouched(city: str) -> None:
    assert fold_city(city) == fold(city)


def test_sankt_is_recognized_inside_a_name() -> None:
    assert fold_city("Bad St. Leonhard") == fold_city("Bad Sankt Leonhard")
