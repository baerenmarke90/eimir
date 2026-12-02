"""The people part of every moment write contract (#1918)."""

from __future__ import annotations

from typing import Self
from uuid import UUID

from pydantic import Field, model_validator

from eimir.api.schema import ApiModel
from eimir.people.moments import MAX_PEOPLE, People, selection


class MomentPeopleCreate(ApiModel):
    person_ids: list[UUID] | None = Field(
        default=None, max_length=MAX_PEOPLE, description="Who was there."
    )
    new_people: list[str] | None = Field(
        default=None,
        max_length=MAX_PEOPLE,
        description="Names of people who do not exist yet; created together with the moment.",
    )

    @model_validator(mode="after")
    def _validate_people(self) -> Self:
        selection(self.person_ids, self.new_people)
        return self

    def named_people(self) -> People | None:
        if not self.person_ids and not self.new_people:
            return None
        return selection(self.person_ids, self.new_people)


class MomentPeopleUpdate(ApiModel):
    person_ids: list[UUID] | None = Field(default=None, max_length=MAX_PEOPLE)
    new_people: list[str] | None = Field(
        default=None,
        max_length=MAX_PEOPLE,
        description="Names of people who do not exist yet; requires personIds.",
    )
    expected_person_ids: list[UUID] | None = Field(default=None, max_length=MAX_PEOPLE)

    @model_validator(mode="after")
    def _validate_people(self) -> Self:
        if {"person_ids", "new_people", "expected_person_ids"} & self.model_fields_set:
            if self.person_ids is None or self.expected_person_ids is None:
                raise ValueError("personIds and expectedPersonIds are required together")
            selection(self.person_ids, self.new_people)
        return self

    def named_people(self) -> People | None:
        return None if self.person_ids is None else selection(self.person_ids, self.new_people)
