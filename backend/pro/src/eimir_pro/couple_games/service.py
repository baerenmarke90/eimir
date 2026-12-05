"""Authoritative state, reveal rules and hand-over notices for remote rounds.

Who of us: both partners answer the same server-chosen questions on their own
devices. A partner's answer to a question becomes readable to the other only
after the other answered that question too. When one partner has answered
everything, the other gets one "your turn" notice; when the second partner
finishes, the first gets one notice that the result is there.

Wish detective: rounds alternate between the partners as giver and guesser.
The server draws the giver's wish from their own readable OPEN
wishes, validates the three clues exactly like the client, hides the wish
from the guesser until the reveal and judges the guess. There are no streaks or
penalties.

Our moments ("Was war zuerst?"): the server lays out 3-5 photo Memories from
different days that both partners may read. Partners take turns placing or
moving one Moment on a shared timeline; each turn hands over with a notice.
The days stay hidden until one partner says the order fits and the other
confirms it unchanged.

Time limit (both two-phone games except Who of us): a game ends on its own
three days after its last move, without revealing anything; the partner it
waits on hears about it one day before (PO 2026-12-02). ``expire_and_remind``
runs on the job queue.
"""

from __future__ import annotations

import random
from dataclasses import dataclass
from datetime import UTC, date, datetime
from uuid import UUID

from sqlalchemy import Select, delete, select
from sqlalchemy.orm import Session

from eimir.authorization import AuthorizationContext, readable
from eimir.core import clock
from eimir.core.errors import ConflictError, ErrorCode, ValidationError
from eimir.domain.events import DomainEvent, EventType, PublicEventPayload
from eimir.memories.models import Memory
from eimir.outbox import service as outbox_service
from eimir.relationship import service as relationship
from eimir.relationship.models import Membership, MembershipStatus
from eimir.wishes.models import Wish, WishStatus
from eimir_pro.couple_games import wish_detective_rules as rules
from eimir_pro.couple_games.models import (
    OUR_MOMENTS_MAX_CARDS,
    OUR_MOMENTS_MIN_CARDS,
    REMINDER_BEFORE_EXPIRY,
    TIME_LIMIT,
    TIME_LIMITED_GAMES,
    WHO_OF_US_QUESTION_IDS,
    WISH_DETECTIVE_CLUE_COUNT,
    WISH_DETECTIVE_MAX_ROUNDS_PER_PARTNER,
    WISH_DETECTIVE_MIN_ROUNDS_PER_PARTNER,
    WISH_DETECTIVE_SKIPS_PER_ROUND,
    CoupleGame,
    CoupleGameKind,
    CoupleGamePayload,
    CoupleGameStatus,
    OurMomentsLastMove,
    OurMomentsMoveKind,
    OurMomentsOrderCard,
    OurMomentsOrderData,
    WhoOfUsData,
    WishDetectiveData,
    WishDetectivePhase,
    WishDetectiveResult,
    WishDetectiveRound,
)
from eimir_pro.couple_games.who_of_us_questions import (
    LEGACY_QUESTION_SET,
    POOL_QUESTION_SET,
    select_round,
)
from eimir_pro.games.service import MemoryCandidate, read_memory_candidates

# Only open wishes take part; a planned wish is no riddle (PO 2026-11-18).
CANDIDATE_WISH_STATUSES = (WishStatus.OPEN.value,)
# Bounded scan per draw; the game uses at most four wishes per partner.
_MAX_DRAW_POOL = 64

SUBJECT_TYPES = {
    CoupleGameKind.WHO_OF_US: "who_of_us_game",
    CoupleGameKind.WISH_DETECTIVE: "wish_detective_game",
    CoupleGameKind.OUR_MOMENTS: "our_moments_game",
}

_random = random.SystemRandom()


class CoupleGameErrorCode:
    COUPLE_REQUIRED = "COUPLE_GAME_COUPLE_REQUIRED"
    ALREADY_OPEN = "COUPLE_GAME_ALREADY_OPEN"
    NOT_OPEN = "COUPLE_GAME_NOT_OPEN"
    NOT_YOUR_TURN = "COUPLE_GAME_NOT_YOUR_TURN"
    UNKNOWN_QUESTION = "WHO_OF_US_UNKNOWN_QUESTION"
    NOT_A_PARTNER = "WHO_OF_US_ANSWER_NOT_A_PARTNER"
    ALREADY_ANSWERED = "WHO_OF_US_ALREADY_ANSWERED"
    WISHES_MISSING = "WISH_DETECTIVE_WISHES_MISSING"
    OWN_WISH_MISSING = "WISH_DETECTIVE_OWN_WISH_MISSING"
    PARTNER_WISH_MISSING = "WISH_DETECTIVE_PARTNER_WISH_MISSING"
    NO_SKIPS_LEFT = "WISH_DETECTIVE_NO_SKIPS_LEFT"
    NO_OTHER_WISH = "WISH_DETECTIVE_NO_OTHER_WISH"
    WISH_UNAVAILABLE = "WISH_DETECTIVE_WISH_UNAVAILABLE"
    CLUES_INVALID = "WISH_DETECTIVE_CLUES_INVALID"
    GUESS_REQUIRED = "WISH_DETECTIVE_GUESS_REQUIRED"
    MOMENTS_MISSING = "OUR_MOMENTS_MOMENTS_MISSING"
    MOVE_INVALID = "OUR_MOMENTS_MOVE_INVALID"
    ORDER_INCOMPLETE = "OUR_MOMENTS_ORDER_INCOMPLETE"


def _stale() -> ConflictError:
    return ConflictError(
        "The game changed. Reload it before trying again.",
        ErrorCode.RESOURCE_VERSION_CONFLICT,
    )


def _members(session: Session, space_id: UUID) -> list[UUID]:
    return list(
        session.scalars(
            select(Membership.account_id)
            .where(
                Membership.space_id == space_id,
                Membership.status == MembershipStatus.ACTIVE.value,
            )
            .order_by(Membership.id)
        )
    )


def other_member(session: Session, context: AuthorizationContext) -> UUID | None:
    return next(
        (member for member in _members(session, context.space_id) if member != context.account_id),
        None,
    )


def partner_of(session: Session, context: AuthorizationContext) -> UUID:
    members = _members(session, context.space_id)
    others = [member for member in members if member != context.account_id]
    if context.account_id not in members or len(members) != 2 or len(others) != 1:
        raise ConflictError(
            "This game needs exactly two partners in the Space.",
            CoupleGameErrorCode.COUPLE_REQUIRED,
        )
    return others[0]


def get_game(
    session: Session, context: AuthorizationContext, kind: CoupleGameKind
) -> CoupleGame | None:
    return session.scalar(
        select(CoupleGame).where(
            CoupleGame.space_id == context.space_id, CoupleGame.game == kind.value
        )
    )


def _current(
    session: Session, context: AuthorizationContext, kind: CoupleGameKind, game_id: UUID
) -> CoupleGame:
    game = get_game(session, context, kind)
    if game is None or game.id != game_id:
        raise _stale()
    if game.status != CoupleGameStatus.OPEN.value:
        raise ConflictError("The game is over.", CoupleGameErrorCode.NOT_OPEN)
    return game


def _clear_for_new_game(
    session: Session, context: AuthorizationContext, kind: CoupleGameKind
) -> None:
    previous = get_game(session, context, kind)
    if previous is None:
        return
    if previous.status == CoupleGameStatus.OPEN.value:
        raise ConflictError(
            "A game is still open. Finish or end it before starting a new one.",
            CoupleGameErrorCode.ALREADY_OPEN,
        )
    # A new game gets a new id, so notices about the previous one go stale.
    session.delete(previous)
    session.flush()


def _notify(
    session: Session,
    context: AuthorizationContext,
    game: CoupleGame,
    recipient: UUID,
) -> None:
    outbox_service.record(
        session,
        DomainEvent(
            type=EventType.COUPLE_GAME_TURN,
            space_id=context.space_id,
            actor_id=context.account_id,
            subject_type=SUBJECT_TYPES[CoupleGameKind(game.game)],
            subject_id=game.id,
            resource_version=game.version,
            payload=PublicEventPayload(recipient_id=recipient),
        ),
    )


def _moved(game: CoupleGame) -> None:
    """A move restarts the time limit and the reminder for the new wait."""
    game.last_move_at = clock.now()
    game.reminded_at = None


def notice_is_current(
    context: AuthorizationContext,
    target_id: object,
    kind: CoupleGameKind,
    *,
    expiring: bool = False,
) -> Select[tuple[UUID]]:
    """A game notice is current while the game still waits on the reader.

    The reminder that a game is about to end only while it is still open.
    """
    statuses = (
        (CoupleGameStatus.OPEN.value,)
        if expiring
        else (CoupleGameStatus.OPEN.value, CoupleGameStatus.FINISHED.value)
    )
    return select(CoupleGame.id).where(
        CoupleGame.id == target_id,
        CoupleGame.space_id == context.space_id,
        CoupleGame.game == kind.value,
        CoupleGame.waiting_on_id == context.account_id,
        CoupleGame.status.in_(statuses),
    )


def expire_and_remind(
    session: Session, *, current_time: datetime | None = None, limit: int = 100
) -> int:
    """End stalled games and remind the partner a game waits on (PO 2026-12-02).

    A game expires three days after its last move. It ends like "Spiel
    beenden", reveals nothing, and its concealed Moments or Wishes return. A
    day before, the partner it waits on gets one quiet reminder; a later move
    restarts both. Returns how many games were handled, at most ``limit`` per
    step.
    """
    instant = current_time or clock.now()
    limited = CoupleGame.game.in_(TIME_LIMITED_GAMES)
    is_open = CoupleGame.status == CoupleGameStatus.OPEN.value
    expired = list(
        session.scalars(
            select(CoupleGame)
            .where(limited, is_open, CoupleGame.last_move_at <= instant - TIME_LIMIT)
            .order_by(CoupleGame.last_move_at, CoupleGame.id)
            .limit(limit)
            .with_for_update(skip_locked=True)
        )
    )
    for game in expired:
        game.status = CoupleGameStatus.ENDED.value
        # Nobody ended it; the partner it waited on satisfies the table check.
        game.ended_by = game.waiting_on_id or game.started_by
        game.waiting_on_id = None
        game.expired_at = instant
    session.flush()
    remaining = limit - len(expired)
    if remaining <= 0:
        return len(expired)
    due = list(
        session.scalars(
            select(CoupleGame)
            .where(
                limited,
                is_open,
                CoupleGame.waiting_on_id.is_not(None),
                CoupleGame.reminded_at.is_(None),
                CoupleGame.last_move_at <= instant - (TIME_LIMIT - REMINDER_BEFORE_EXPIRY),
                CoupleGame.last_move_at > instant - TIME_LIMIT,
            )
            .order_by(CoupleGame.last_move_at, CoupleGame.id)
            .limit(remaining)
            .with_for_update(skip_locked=True)
        )
    )
    for game in due:
        recipient = game.waiting_on_id
        if recipient is None:
            continue
        partner = next(
            (member for member in _members(session, game.space_id) if member != recipient),
            None,
        )
        game.reminded_at = instant
        session.flush()
        if partner is None:
            continue
        outbox_service.record(
            session,
            DomainEvent(
                type=EventType.COUPLE_GAME_EXPIRING,
                space_id=game.space_id,
                # The partner who moved last is the one waiting; the notice names them.
                actor_id=partner,
                subject_type=SUBJECT_TYPES[CoupleGameKind(game.game)],
                subject_id=game.id,
                resource_version=game.version,
                payload=PublicEventPayload(recipient_id=recipient),
            ),
        )
    session.flush()
    return len(expired) + len(due)


def end_game(
    session: Session, context: AuthorizationContext, kind: CoupleGameKind, *, game_id: UUID
) -> CoupleGame:
    """Either partner may end an open game; what was played stays readable."""
    relationship.lock_space(session, context.space_id)
    partner_of(session, context)
    game = _current(session, context, kind, game_id)
    game.status = CoupleGameStatus.ENDED.value
    game.ended_by = context.account_id
    game.waiting_on_id = None
    session.flush()
    return game


def purge_space(session: Session, space_id: UUID) -> None:
    """Drop the remote games when the couple changes; wishes stay untouched."""
    session.execute(delete(CoupleGame).where(CoupleGame.space_id == space_id))
    session.flush()


# --- Who of us ------------------------------------------------------------------


def start_who_of_us(
    session: Session,
    context: AuthorizationContext,
    *,
    question_set: int = LEGACY_QUESTION_SET,
) -> CoupleGame:
    """Open a remote game with the Space's next round of questions.

    Clients that render the themed pool send its question set and get the
    next five questions of the Space's rotation; older clients keep the first
    eight questions they know.
    """
    relationship.lock_space(session, context.space_id)
    partner_of(session, context)
    previous = get_game(session, context, CoupleGameKind.WHO_OF_US)
    _clear_for_new_game(session, context, CoupleGameKind.WHO_OF_US)
    round_number: int | None = None
    if question_set >= POOL_QUESTION_SET:
        last = previous.payload.who_of_us if previous is not None else None
        round_number = (
            last.round_number + 1 if last is not None and last.round_number is not None else 0
        )
        questions = list(select_round(context.space_id, round_number))
    else:
        questions = list(WHO_OF_US_QUESTION_IDS)
        _random.shuffle(questions)
    game = CoupleGame(
        space_id=context.space_id,
        game=CoupleGameKind.WHO_OF_US.value,
        status=CoupleGameStatus.OPEN.value,
        started_by=context.account_id,
        waiting_on_id=None,
        payload=CoupleGamePayload(
            who_of_us=WhoOfUsData(question_ids=questions, round_number=round_number, answers={})
        ),
    )
    session.add(game)
    session.flush()
    return game


def answer_who_of_us(
    session: Session,
    context: AuthorizationContext,
    *,
    game_id: UUID,
    question_id: str,
    partner_id: UUID,
) -> CoupleGame:
    """Record which partner one question applies to, in the reader's own view."""
    relationship.lock_space(session, context.space_id)
    partner = partner_of(session, context)
    game = _current(session, context, CoupleGameKind.WHO_OF_US, game_id)
    data = game.payload.who_of_us
    if data is None:
        raise _stale()
    if question_id not in data.question_ids:
        raise ValidationError(
            "The question is not part of this game.", CoupleGameErrorCode.UNKNOWN_QUESTION
        )
    if partner_id not in {context.account_id, partner}:
        raise ValidationError(
            "An answer names one of the two partners.", CoupleGameErrorCode.NOT_A_PARTNER
        )
    mine = data.answers.get(context.account_id, {})
    if question_id in mine:
        raise ConflictError(
            "This question is already answered.", CoupleGameErrorCode.ALREADY_ANSWERED
        )
    answers = {**data.answers, context.account_id: {**mine, question_id: partner_id}}
    game.payload = CoupleGamePayload(
        who_of_us=WhoOfUsData(
            question_ids=list(data.question_ids), round_number=data.round_number, answers=answers
        )
    )
    total = len(data.question_ids)
    i_am_done = len(answers[context.account_id]) == total
    partner_done = len(answers.get(partner, {})) == total
    notify = False
    if i_am_done and partner_done:
        game.status = CoupleGameStatus.FINISHED.value
        game.waiting_on_id = partner
        notify = True
    elif i_am_done:
        # Exactly once per game: answers cannot be withdrawn.
        game.waiting_on_id = partner
        notify = True
    session.flush()
    if notify:
        _notify(session, context, game, partner)
    return game


# --- Wish detective ---------------------------------------------------------------


@dataclass(frozen=True)
class WishReadiness:
    own_wishes_available: bool
    partner_wishes_available: bool


def _candidate_ids(
    session: Session, space_id: UUID, owner_id: UUID, *, limit: int = _MAX_DRAW_POOL
) -> list[UUID]:
    """The owner's own readable OPEN wishes with a title.

    The owner's authorization context is used, like ``read_wish_candidates``
    does for the reader; wishes are Space-shared, so the guesser can read the
    same wish at the reveal.
    """
    owner = AuthorizationContext(account_id=owner_id, space_id=space_id)
    statement = (
        readable(Wish, owner)
        .where(Wish.status.in_(CANDIDATE_WISH_STATUSES), Wish.owner_id == owner_id)
        .order_by(Wish.created_at.desc(), Wish.id.desc())
    )
    found: list[UUID] = []
    for wish in session.execute(statement).scalars().yield_per(100):
        if wish.payload.title.strip():
            found.append(wish.id)
            if len(found) >= limit:
                break
    return found


def readiness(session: Session, context: AuthorizationContext) -> WishReadiness:
    """Whether each partner has at least one wish to play; never a count."""
    partner = other_member(session, context)
    return WishReadiness(
        own_wishes_available=bool(
            _candidate_ids(session, context.space_id, context.account_id, limit=1)
        ),
        partner_wishes_available=partner is not None
        and bool(_candidate_ids(session, context.space_id, partner, limit=1)),
    )


def wish_titles(
    session: Session, context: AuthorizationContext, wish_ids: set[UUID]
) -> dict[UUID, str]:
    """Live titles of the wishes the reader may read (any status)."""
    if not wish_ids:
        return {}
    return {
        wish.id: wish.payload.title.strip()
        for wish in session.scalars(readable(Wish, context).where(Wish.id.in_(wish_ids)))
    }


def hidden_wish_ids(session: Session, context: AuthorizationContext) -> frozenset[UUID]:
    """The partner's wishes the reader must not see while they still guess (#2158 H).

    In an open remote game every partner guesses in turn, so the pool the
    partner's next clues are drawn from stays hidden as a whole: all of the
    partner's OPEN wishes, not only the current round's, otherwise the small
    pool could be narrowed down in the Wishes tab. A wish is revealed with
    its round; the rest once the partner has no clue round left or the game
    is over. Local pass-and-play keeps no server state and hides nothing.
    """
    game = session.scalar(
        select(CoupleGame).where(
            CoupleGame.space_id == context.space_id,
            CoupleGame.game == CoupleGameKind.WISH_DETECTIVE.value,
            CoupleGame.status == CoupleGameStatus.OPEN.value,
        )
    )
    data = game.payload.wish_detective if game is not None else None
    partner = other_member(session, context) if data is not None else None
    if data is None or partner is None:
        return frozenset()
    rounds_given = sum(
        1 for round_ in data.rounds if round_.giver_id == partner and round_.result is not None
    )
    # Rounds alternate, so each partner gives half of them.
    if rounds_given * 2 >= data.rounds_total:
        return frozenset()
    revealed = {round_.wish_id for round_ in data.rounds if round_.result is not None}
    pool = session.scalars(
        select(Wish.id).where(
            Wish.space_id == context.space_id,
            Wish.owner_id == partner,
            Wish.status.in_(CANDIDATE_WISH_STATUSES),
        )
    )
    return frozenset(wish_id for wish_id in pool if wish_id not in revealed)


def hidden_memory_ids(session: Session, context: AuthorizationContext) -> frozenset[UUID]:
    """The Moments an open "Was war zuerst?" game keeps out of Momente (#2483).

    Both partners order them by date, so both must not find a day, or a place
    on the timeline, elsewhere in the app until the order is revealed. Ended
    and finished games hide nothing; one-phone games keep no server state.
    """
    game = session.scalar(
        select(CoupleGame).where(
            CoupleGame.space_id == context.space_id,
            CoupleGame.game == CoupleGameKind.OUR_MOMENTS.value,
            CoupleGame.status == CoupleGameStatus.OPEN.value,
        )
    )
    data = game.payload.our_moments_order if game is not None else None
    if data is None:
        return frozenset()
    return frozenset(card.memory_id for card in data.cards)


def phase_of(round_: WishDetectiveRound) -> WishDetectivePhase | None:
    if round_.result is not None:
        return None
    if round_.guess is not None:
        return WishDetectivePhase.JUDGE
    return WishDetectivePhase.GUESS if round_.clues else WishDetectivePhase.CLUE


def _draw(
    session: Session,
    space_id: UUID,
    giver_id: UUID,
    data: WishDetectiveData,
    *,
    exclude: UUID | None = None,
) -> UUID | None:
    pool = [wish for wish in _candidate_ids(session, space_id, giver_id) if wish != exclude]
    drawn = set(data.drawn_wish_ids)
    fresh = [wish for wish in pool if wish not in drawn]
    if fresh:
        return _random.choice(fresh)
    # Only skipped wishes are left: they may come back, a played one never.
    played = {round_.wish_id for round_ in data.rounds if round_.result is not None}
    skipped = [wish for wish in pool if wish not in played]
    return _random.choice(skipped) if skipped else None


def start_wish_detective(session: Session, context: AuthorizationContext) -> CoupleGame:
    """Open a game; the partner who opens it gives the first clues."""
    relationship.lock_space(session, context.space_id)
    partner = partner_of(session, context)
    existing = get_game(session, context, CoupleGameKind.WISH_DETECTIVE)
    if existing is not None and existing.status == CoupleGameStatus.OPEN.value:
        raise ConflictError(
            "A game is still open. Finish or end it before starting a new one.",
            CoupleGameErrorCode.ALREADY_OPEN,
        )
    limit = WISH_DETECTIVE_MAX_ROUNDS_PER_PARTNER
    mine = _candidate_ids(session, context.space_id, context.account_id)
    theirs = _candidate_ids(session, context.space_id, partner, limit=limit)
    per_partner = min(len(mine), len(theirs), limit)
    if per_partner < WISH_DETECTIVE_MIN_ROUNDS_PER_PARTNER:
        code = (
            CoupleGameErrorCode.WISHES_MISSING
            if not mine and not theirs
            else CoupleGameErrorCode.OWN_WISH_MISSING
            if not mine
            else CoupleGameErrorCode.PARTNER_WISH_MISSING
        )
        raise ConflictError("Each partner needs at least one wish to play.", code)
    _clear_for_new_game(session, context, CoupleGameKind.WISH_DETECTIVE)
    first = _random.choice(mine)
    game = CoupleGame(
        space_id=context.space_id,
        game=CoupleGameKind.WISH_DETECTIVE.value,
        status=CoupleGameStatus.OPEN.value,
        started_by=context.account_id,
        waiting_on_id=context.account_id,
        last_move_at=clock.now(),
        payload=CoupleGamePayload(
            wish_detective=WishDetectiveData(
                rounds_total=2 * per_partner,
                rounds=[WishDetectiveRound(giver_id=context.account_id, wish_id=first)],
                drawn_wish_ids=[first],
            )
        ),
    )
    session.add(game)
    session.flush()
    return game


def _open_round(
    session: Session,
    context: AuthorizationContext,
    *,
    game_id: UUID,
    round_index: int,
    phase: WishDetectivePhase,
) -> tuple[CoupleGame, WishDetectiveData, WishDetectiveRound]:
    game = _current(session, context, CoupleGameKind.WISH_DETECTIVE, game_id)
    data = game.payload.wish_detective
    if data is None or not data.rounds or len(data.rounds) - 1 != round_index:
        raise _stale()
    current = data.rounds[-1]
    if phase_of(current) is not phase:
        raise _stale()
    giving = current.giver_id == context.account_id
    # The giver gives the clues and judges a near-miss; the guesser guesses.
    if giving != (phase is not WishDetectivePhase.GUESS):
        raise ConflictError("It is not your turn.", CoupleGameErrorCode.NOT_YOUR_TURN)
    return game, data, current


def _store(
    game: CoupleGame,
    data: WishDetectiveData,
    rounds: list[WishDetectiveRound],
    *,
    rounds_total: int | None = None,
    drawn: list[UUID] | None = None,
) -> None:
    _moved(game)
    game.payload = CoupleGamePayload(
        wish_detective=WishDetectiveData(
            rounds_total=data.rounds_total if rounds_total is None else rounds_total,
            rounds=rounds,
            drawn_wish_ids=list(data.drawn_wish_ids) if drawn is None else drawn,
        )
    )


def _finish_early(
    session: Session,
    context: AuthorizationContext,
    game: CoupleGame,
    data: WishDetectiveData,
    played: list[WishDetectiveRound],
    partner: UUID,
) -> None:
    """No wish is left for the next giver: the game ends with what was played."""
    _store(game, data, played, rounds_total=len(played))
    game.status = CoupleGameStatus.FINISHED.value
    game.waiting_on_id = partner if played else None
    session.flush()
    if played:
        _notify(session, context, game, partner)


def skip_wish(
    session: Session, context: AuthorizationContext, *, game_id: UUID, round_index: int
) -> CoupleGame:
    """Draw another of the giver's wishes; free when the current one vanished."""
    relationship.lock_space(session, context.space_id)
    partner = partner_of(session, context)
    game, data, current = _open_round(
        session,
        context,
        game_id=game_id,
        round_index=round_index,
        phase=WishDetectivePhase.CLUE,
    )
    available = current.wish_id in wish_titles(session, context, {current.wish_id})
    if available and current.skips >= WISH_DETECTIVE_SKIPS_PER_ROUND:
        raise ConflictError(
            "No more wishes can be skipped in this round.", CoupleGameErrorCode.NO_SKIPS_LEFT
        )
    replacement = _draw(
        session, context.space_id, context.account_id, data, exclude=current.wish_id
    )
    if replacement is None:
        if available:
            raise ConflictError(
                "There is no other wish to draw.", CoupleGameErrorCode.NO_OTHER_WISH
            )
        _finish_early(session, context, game, data, data.rounds[:-1], partner)
        return game
    rounds = [
        *data.rounds[:-1],
        WishDetectiveRound(
            giver_id=current.giver_id,
            wish_id=replacement,
            skips=current.skips + (1 if available else 0),
        ),
    ]
    drawn = [*data.drawn_wish_ids, *([] if replacement in data.drawn_wish_ids else [replacement])]
    _store(game, data, rounds, drawn=drawn)
    session.flush()
    return game


def submit_clues(
    session: Session,
    context: AuthorizationContext,
    *,
    game_id: UUID,
    round_index: int,
    clues: list[str],
) -> CoupleGame:
    relationship.lock_space(session, context.space_id)
    partner = partner_of(session, context)
    game, data, current = _open_round(
        session,
        context,
        game_id=game_id,
        round_index=round_index,
        phase=WishDetectivePhase.CLUE,
    )
    title = wish_titles(session, context, {current.wish_id}).get(current.wish_id)
    if not title:
        raise ConflictError(
            "The wish is no longer available. Draw another one.",
            CoupleGameErrorCode.WISH_UNAVAILABLE,
        )
    if len(clues) != WISH_DETECTIVE_CLUE_COUNT or any(rules.validate_clues(clues, title)):
        raise ValidationError(
            "Each clue is one new word that is not part of the wish.",
            CoupleGameErrorCode.CLUES_INVALID,
        )
    rounds = [
        *data.rounds[:-1],
        current.model_copy(update={"clues": [rules.display_clue(clue) for clue in clues]}),
    ]
    _store(game, data, rounds)
    game.waiting_on_id = partner
    session.flush()
    _notify(session, context, game, partner)
    return game


def guess_wish(
    session: Session,
    context: AuthorizationContext,
    *,
    game_id: UUID,
    round_index: int,
    guess: str | None,
    judging: bool = False,
) -> CoupleGame:
    """Take a guess (``None`` passes); reveal it or hand it to the giver to judge.

    An exact match (``rules.is_guess_correct``) and a pass reveal at once. Any
    other guess is judged by the wish giver when the guessing client supports
    it (``judging``): the round then waits in the JUDGE phase. Clients that do
    not send ``judging`` keep the automatic judgement.
    """
    relationship.lock_space(session, context.space_id)
    partner = partner_of(session, context)
    game, data, current = _open_round(
        session,
        context,
        game_id=game_id,
        round_index=round_index,
        phase=WishDetectivePhase.GUESS,
    )
    cleaned = rules.display_clue(guess) if guess is not None else None
    if cleaned is not None and not cleaned:
        raise ValidationError("A guess cannot be empty.", CoupleGameErrorCode.GUESS_REQUIRED)
    title = wish_titles(session, context, {current.wish_id}).get(current.wish_id)
    if not title:
        result = WishDetectiveResult.VOID
    elif cleaned is None:
        result = WishDetectiveResult.PASSED
    elif rules.is_guess_correct(cleaned, title):
        result = WishDetectiveResult.CORRECT
    elif judging:
        # The giver decides; the guess stays visible to both, the wish does not.
        _store(
            game,
            data,
            [*data.rounds[:-1], current.model_copy(update={"guess": cleaned})],
        )
        game.waiting_on_id = partner
        session.flush()
        _notify(session, context, game, partner)
        return game
    else:
        result = WishDetectiveResult.INCORRECT
    played = [
        *data.rounds[:-1],
        current.model_copy(update={"guess": cleaned, "result": result}),
    ]
    # The guesser gives the next clues.
    _continue_after_reveal(session, context, game, data, played, next_giver=context.account_id)
    return game


def judge_guess(
    session: Session,
    context: AuthorizationContext,
    *,
    game_id: UUID,
    round_index: int,
    counts: bool,
) -> CoupleGame:
    """The wish giver decides whether a near-miss guess counts."""
    relationship.lock_space(session, context.space_id)
    partner = partner_of(session, context)
    game, data, current = _open_round(
        session,
        context,
        game_id=game_id,
        round_index=round_index,
        phase=WishDetectivePhase.JUDGE,
    )
    title = wish_titles(session, context, {current.wish_id}).get(current.wish_id)
    if not title:
        result = WishDetectiveResult.VOID
    else:
        result = WishDetectiveResult.CORRECT if counts else WishDetectiveResult.INCORRECT
    played = [*data.rounds[:-1], current.model_copy(update={"result": result})]
    # The guesser (the judge's partner) gives the next clues.
    _continue_after_reveal(session, context, game, data, played, next_giver=partner)
    return game


def _continue_after_reveal(
    session: Session,
    context: AuthorizationContext,
    game: CoupleGame,
    data: WishDetectiveData,
    played: list[WishDetectiveRound],
    *,
    next_giver: UUID,
) -> None:
    """Finish the game or open the next round for ``next_giver``.

    A notice goes to the partner whenever the next move is theirs; the acting
    partner already sees the result.
    """
    partner = partner_of(session, context)
    if len(played) >= data.rounds_total:
        _store(game, data, played)
        game.status = CoupleGameStatus.FINISHED.value
        game.waiting_on_id = partner
        session.flush()
        _notify(session, context, game, partner)
        return
    _store(game, data, played)
    revealed = game.payload.wish_detective
    following = _draw(session, context.space_id, next_giver, revealed) if revealed else None
    if following is None:
        _finish_early(session, context, game, data, played, partner)
        return
    drawn = [*data.drawn_wish_ids, *([] if following in data.drawn_wish_ids else [following])]
    _store(
        game,
        data,
        [*played, WishDetectiveRound(giver_id=next_giver, wish_id=following)],
        drawn=drawn,
    )
    game.waiting_on_id = next_giver
    session.flush()
    if next_giver != context.account_id:
        _notify(session, context, game, next_giver)


# --- Our moments -----------------------------------------------------------------


def _shared_memory_candidates(
    session: Session, space_id: UUID, first: UUID, second: UUID
) -> list[MemoryCandidate]:
    """Photo Memories both partners may read, with the first partner's image choice."""
    mine = read_memory_candidates(
        session, AuthorizationContext(account_id=first, space_id=space_id)
    )
    theirs = {
        candidate.memory_id
        for candidate in read_memory_candidates(
            session, AuthorizationContext(account_id=second, space_id=space_id)
        )
    }
    return [candidate for candidate in mine if candidate.memory_id in theirs]


def start_our_moments(session: Session, context: AuthorizationContext) -> CoupleGame:
    """Lay out 3-5 shared photo Moments from different days; the opener moves first."""
    relationship.lock_space(session, context.space_id)
    partner = partner_of(session, context)
    existing = get_game(session, context, CoupleGameKind.OUR_MOMENTS)
    if existing is not None and existing.status == CoupleGameStatus.OPEN.value:
        raise ConflictError(
            "A game is still open. Finish or end it before starting a new one.",
            CoupleGameErrorCode.ALREADY_OPEN,
        )
    candidates = _shared_memory_candidates(session, context.space_id, context.account_id, partner)
    by_day: dict[date, list[MemoryCandidate]] = {}
    for candidate in candidates:
        by_day.setdefault(candidate.effective_date, []).append(candidate)
    if len(by_day) < OUR_MOMENTS_MIN_CARDS:
        raise ConflictError(
            "At least three shared photo moments from different days are needed.",
            CoupleGameErrorCode.MOMENTS_MISSING,
        )
    days = _random.sample(sorted(by_day), min(len(by_day), OUR_MOMENTS_MAX_CARDS))
    chosen = [_random.choice(by_day[day]) for day in days]
    _random.shuffle(chosen)
    _clear_for_new_game(session, context, CoupleGameKind.OUR_MOMENTS)
    game = CoupleGame(
        space_id=context.space_id,
        game=CoupleGameKind.OUR_MOMENTS.value,
        status=CoupleGameStatus.OPEN.value,
        started_by=context.account_id,
        waiting_on_id=context.account_id,
        last_move_at=clock.now(),
        payload=CoupleGamePayload(
            our_moments_order=OurMomentsOrderData(
                cards=[
                    OurMomentsOrderCard(
                        memory_id=candidate.memory_id,
                        attachment_id=candidate.image_attachment_id,
                    )
                    for candidate in chosen
                ]
            )
        ),
    )
    session.add(game)
    session.flush()
    return game


def readable_cards(
    session: Session, context: AuthorizationContext, data: OurMomentsOrderData
) -> dict[UUID, MomentFace]:
    """The game's Moments the reader may still read; a deleted one drops out."""
    return moment_faces(session, context, {card.memory_id for card in data.cards})


def move_moment(
    session: Session,
    context: AuthorizationContext,
    *,
    game_id: UUID,
    moves_done: int,
    kind: OurMomentsMoveKind,
    memory_id: UUID | None,
    index: int | None,
) -> CoupleGame:
    """One turn: place a card, move a placed card, or agree with the order.

    Every turn hands over to the partner with one neutral notice. The game is
    revealed when one partner agrees and the other then agrees too without a
    change in between; any placement or move withdraws an agreement.
    """
    relationship.lock_space(session, context.space_id)
    partner = partner_of(session, context)
    game = _current(session, context, CoupleGameKind.OUR_MOMENTS, game_id)
    data = game.payload.our_moments_order
    if data is None or data.moves_done != moves_done:
        raise _stale()
    if game.waiting_on_id != context.account_id:
        raise ConflictError("It is not your turn.", CoupleGameErrorCode.NOT_YOUR_TURN)
    faces = readable_cards(session, context, data)
    # Moments deleted mid-game leave the board for both partners.
    order = [memory for memory in data.order if memory in faces]
    tray = [
        card.memory_id
        for card in data.cards
        if card.memory_id in faces and card.memory_id not in order
    ]
    if len(faces) < 2:
        game.status = CoupleGameStatus.ENDED.value
        game.ended_by = context.account_id
        game.waiting_on_id = None
        session.flush()
        return game
    agreed_by: UUID | None = None
    if kind is OurMomentsMoveKind.AGREE:
        if tray:
            raise ValidationError(
                "Every moment needs a place before you can agree.",
                CoupleGameErrorCode.ORDER_INCOMPLETE,
            )
        last = OurMomentsLastMove(player_id=context.account_id, kind=kind)
        if data.agreed_by == partner:
            game.payload = CoupleGamePayload(
                our_moments_order=data.model_copy(
                    update={
                        "order": order,
                        "moves_done": data.moves_done + 1,
                        "agreed_by": None,
                        "last_move": last,
                    }
                )
            )
            game.status = CoupleGameStatus.FINISHED.value
            game.waiting_on_id = partner
            _moved(game)
            session.flush()
            _notify(session, context, game, partner)
            return game
        agreed_by = context.account_id
    else:
        if memory_id is None or index is None:
            raise ValidationError(
                "A placement names a moment and a place.", CoupleGameErrorCode.MOVE_INVALID
            )
        if kind is OurMomentsMoveKind.PLACE:
            valid = memory_id in tray and 0 <= index <= len(order)
            order = [*order[:index], memory_id, *order[index:]] if valid else order
        else:
            valid = memory_id in order and 0 <= index < len(order)
            if valid:
                rest = [memory for memory in order if memory != memory_id]
                order = [*rest[:index], memory_id, *rest[index:]]
        if not valid:
            raise ValidationError("This moment cannot go there.", CoupleGameErrorCode.MOVE_INVALID)
        last = OurMomentsLastMove(
            player_id=context.account_id, kind=kind, memory_id=memory_id, index=index
        )
    game.payload = CoupleGamePayload(
        our_moments_order=data.model_copy(
            update={
                "order": order,
                "moves_done": data.moves_done + 1,
                "agreed_by": agreed_by,
                "last_move": last,
            }
        )
    )
    game.waiting_on_id = partner
    _moved(game)
    session.flush()
    _notify(session, context, game, partner)
    return game


def true_positions(order: list[UUID], faces: dict[UUID, MomentFace]) -> list[bool]:
    """Whether each place of ``order`` matches the true chronology.

    A place is right when its Moment's day equals the day that belongs there,
    so Moments from the same day count in either order.
    """
    days = sorted(faces[memory].effective_date for memory in order)
    return [faces[memory].effective_date == day for memory, day in zip(order, days, strict=True)]


@dataclass(frozen=True)
class MomentFace:
    memory_id: UUID
    title: str
    effective_date: date


def moment_faces(
    session: Session, context: AuthorizationContext, memory_ids: set[UUID]
) -> dict[UUID, MomentFace]:
    """Live title and date of the Memories the reader may read."""
    if not memory_ids:
        return {}
    faces: dict[UUID, MomentFace] = {}
    for memory in session.scalars(readable(Memory, context).where(Memory.id.in_(memory_ids))):
        created_at = memory.created_at
        if created_at.tzinfo is None:
            created_at = created_at.replace(tzinfo=UTC)
        faces[memory.id] = MomentFace(
            memory_id=memory.id,
            title=memory.payload.label.strip(),
            effective_date=memory.happened_on or created_at.astimezone(UTC).date(),
        )
    return faces
