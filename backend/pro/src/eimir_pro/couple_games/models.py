"""One remote game per Space and game type, played on two devices.

The pass-and-play games "Who of us", "Wish detective" and "Our moments" can
also be played at a distance: each partner plays on their own phone, at their own pace. The row
keeps the current (or last) game of each type; a new game replaces a finished
or ended one. Answers, clues and guesses live in a protected payload. The
plain columns hold only what authorization and notice currency need: the
status and whose move it is. Wishes and Memories are referenced by id; their
titles and images are always read live through the ordinary authorization and
never copied here.
"""

from __future__ import annotations

from datetime import datetime, timedelta
from enum import StrEnum
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    SmallInteger,
    String,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects import postgresql
from sqlalchemy.orm import Mapped, mapped_column

from eimir.db.base import Base
from eimir.db.mixins import IdMixin, TimestampMixin, VersionMixin
from eimir.db.protected_payload import ProtectedPayloadJSON
from eimir.domain.payload import ProtectedPayload
from eimir_pro.couple_games.who_of_us_questions import LEGACY_QUESTION_IDS

# Owned editorial ids; the question wording stays in client localization. The
# pool and its rotation live in ``who_of_us_questions``.
WHO_OF_US_QUESTION_IDS = LEGACY_QUESTION_IDS

WISH_DETECTIVE_MAX_ROUNDS_PER_PARTNER = 4
WISH_DETECTIVE_MIN_ROUNDS_PER_PARTNER = 1
WISH_DETECTIVE_SKIPS_PER_ROUND = 3
WISH_DETECTIVE_CLUE_COUNT = 3
WISH_DETECTIVE_MAX_CLUE_INPUT = 64
WISH_DETECTIVE_MAX_GUESS_LENGTH = 200

# "Was war zuerst?": 3-5 photo Moments, each from a different day (PO
# 2026-12-02); same rule as selectOrderRound in ourMomentsOrderSession.ts.
OUR_MOMENTS_MIN_CARDS = 3
OUR_MOMENTS_MAX_CARDS = 5

# A two-phone "Was war zuerst?" or Wish detective game ends on its own three
# days after the last move; the partner it waits on hears about it one day
# before (PO 2026-12-02). Who of us has no time limit.
TIME_LIMIT = timedelta(days=3)
REMINDER_BEFORE_EXPIRY = timedelta(days=1)
TIME_LIMITED_GAMES = ("WISH_DETECTIVE", "OUR_MOMENTS")


class CoupleGameKind(StrEnum):
    WHO_OF_US = "WHO_OF_US"
    WISH_DETECTIVE = "WISH_DETECTIVE"
    OUR_MOMENTS = "OUR_MOMENTS"


class CoupleGameStatus(StrEnum):
    OPEN = "OPEN"
    FINISHED = "FINISHED"
    # Either partner may end an open game early; what was played stays readable.
    ENDED = "ENDED"


class WishDetectivePhase(StrEnum):
    CLUE = "CLUE"
    GUESS = "GUESS"
    # A guess that is not an exact match waits for the wish giver to judge it.
    JUDGE = "JUDGE"


class WishDetectiveResult(StrEnum):
    CORRECT = "CORRECT"
    INCORRECT = "INCORRECT"
    PASSED = "PASSED"
    # The wish was deleted before the guess could be judged; nobody scores.
    VOID = "VOID"


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class WhoOfUsData(_Strict):
    question_ids: list[str]
    # Position in the Space's question rotation; the next game plays the next
    # round. Absent for games started from the first eight questions.
    round_number: int | None = None
    # answering partner -> question id -> the partner the answer points to
    answers: dict[UUID, dict[str, UUID]] = Field(default_factory=dict)


class WishDetectiveRound(_Strict):
    giver_id: UUID
    wish_id: UUID
    skips: int = 0
    clues: list[str] = Field(default_factory=list)
    guess: str | None = None
    result: WishDetectiveResult | None = None


class WishDetectiveData(_Strict):
    rounds_total: int
    rounds: list[WishDetectiveRound] = Field(default_factory=list)
    # Every wish drawn in this game (played or skipped), so none repeats.
    drawn_wish_ids: list[UUID] = Field(default_factory=list)


class OurMomentsCard(_Strict):
    memory_id: UUID
    attachment_id: UUID
    face: Literal["PHOTO", "CONTEXT"]


class OurMomentsTurn(_Strict):
    player_id: UUID
    positions: list[int]
    matched: bool


class OurMomentsData(_Strict):
    """The retired remote Memory board.

    Kept only so stored rows still load; the 0204 migration ended every open
    one, and the view treats such a row as no current game (PO 2026-12-02).
    """

    cards: list[OurMomentsCard]
    matched: list[int] = Field(default_factory=list)
    flipped: list[int] = Field(default_factory=list)
    flips_done: int = 0
    scores: dict[UUID, int] = Field(default_factory=dict)
    last_turn: OurMomentsTurn | None = None


class OurMomentsMoveKind(StrEnum):
    PLACE = "PLACE"
    MOVE = "MOVE"
    AGREE = "AGREE"


class OurMomentsOrderCard(_Strict):
    memory_id: UUID
    attachment_id: UUID


class OurMomentsLastMove(_Strict):
    player_id: UUID
    kind: OurMomentsMoveKind
    memory_id: UUID | None = None
    # Zero-based place on the timeline after the move.
    index: int | None = None


class OurMomentsOrderData(_Strict):
    """ "Was war zuerst?": the couple orders their Moments, earliest first.

    ``cards`` is the tray in its fixed, shuffled start order; ``order`` is the
    timeline so far. Titles, photos and dates are always read live.
    """

    cards: list[OurMomentsOrderCard]
    order: list[UUID] = Field(default_factory=list)
    moves_done: int = 0
    # The partner who said "Passt so" for the current order; any change clears it.
    agreed_by: UUID | None = None
    last_move: OurMomentsLastMove | None = None


class CoupleGamePayload(ProtectedPayload):
    who_of_us: WhoOfUsData | None = None
    wish_detective: WishDetectiveData | None = None
    our_moments: OurMomentsData | None = None
    our_moments_order: OurMomentsOrderData | None = None


class CoupleGame(IdMixin, TimestampMixin, VersionMixin, Base):
    __tablename__ = "couple_games"

    space_id: Mapped[UUID] = mapped_column(
        postgresql.UUID(as_uuid=True),
        ForeignKey("spaces.id", ondelete="CASCADE"),
        nullable=False,
    )
    game: Mapped[str] = mapped_column(String(16), nullable=False)
    status: Mapped[str] = mapped_column(String(10), nullable=False)
    started_by: Mapped[UUID] = mapped_column(postgresql.UUID(as_uuid=True), nullable=False)
    ended_by: Mapped[UUID | None] = mapped_column(postgresql.UUID(as_uuid=True), nullable=True)
    # The partner the game waits on: whose move it is while open (absent in
    # Who of us while both still answer), and the partner with a fresh result
    # once finished. A notice for the game is current only for this partner.
    waiting_on_id: Mapped[UUID | None] = mapped_column(postgresql.UUID(as_uuid=True), nullable=True)
    # The last move of an open game; the time limit counts from here (#2483).
    last_move_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    # The reminder for the current wait went out; a new move clears it.
    reminded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # The game ended on its own because nobody moved within the time limit.
    expired_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    crypto_version: Mapped[int] = mapped_column(SmallInteger, nullable=False, default=0)
    payload: Mapped[CoupleGamePayload] = mapped_column(
        ProtectedPayloadJSON(CoupleGamePayload), nullable=False
    )

    __table_args__ = (
        UniqueConstraint("space_id", "game", name="uq_couple_games_space_game"),
        CheckConstraint(
            "game IN ('WHO_OF_US', 'WISH_DETECTIVE', 'OUR_MOMENTS')", name="game_allowed"
        ),
        CheckConstraint("status IN ('OPEN', 'FINISHED', 'ENDED')", name="status_allowed"),
        CheckConstraint(
            "status <> 'ENDED' OR waiting_on_id IS NULL", name="nobody_waited_on_once_ended"
        ),
        CheckConstraint(
            "(status = 'ENDED') = (ended_by IS NOT NULL)", name="ended_by_matches_status"
        ),
        CheckConstraint("expired_at IS NULL OR status = 'ENDED'", name="expired_only_when_ended"),
        CheckConstraint("crypto_version >= 0", name="crypto_version_is_non_negative"),
    )

    @property
    def expires_at(self) -> datetime | None:
        """When an open time-limited game ends on its own; ``None`` otherwise."""
        if self.status != CoupleGameStatus.OPEN.value or self.game not in TIME_LIMITED_GAMES:
            return None
        return self.last_move_at + TIME_LIMIT
