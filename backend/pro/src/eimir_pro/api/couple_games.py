"""Premium-protected remote rounds for Who of us, Wish detective and Our moments.

Each partner plays on their own device. Every route resolves authentication and
Space membership first and then asks the central entitlement authority for
``games.couple``, exactly like picture ping-pong. A response is always built
for the reading partner: an answer of the other partner appears only after the
reader answered the same question, and a wish stays hidden from the guesser
until the round is revealed.
"""

from __future__ import annotations

from datetime import date, datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query, Response
from pydantic import ConfigDict, Field

from eimir.api.deps import Authorization, DbSession, ensure_capability
from eimir.api.errors import problem_responses
from eimir.api.schema import ApiModel
from eimir.authorization import AuthorizationContext
from eimir.entitlements.models import Capability
from eimir_pro.couple_games import service
from eimir_pro.couple_games.models import (
    OUR_MOMENTS_MAX_CARDS,
    WISH_DETECTIVE_CLUE_COUNT,
    WISH_DETECTIVE_MAX_CLUE_INPUT,
    WISH_DETECTIVE_MAX_GUESS_LENGTH,
    WISH_DETECTIVE_MAX_ROUNDS_PER_PARTNER,
    WISH_DETECTIVE_SKIPS_PER_ROUND,
    CoupleGame,
    CoupleGameKind,
    CoupleGameStatus,
    OurMomentsMoveKind,
    WishDetectivePhase,
    WishDetectiveResult,
)

router = APIRouter(tags=["games"])

_WHO_OF_US = "/spaces/{spaceId}/games/who-of-us"
_WISH_DETECTIVE = "/spaces/{spaceId}/games/wish-detective"
_OUR_MOMENTS = "/spaces/{spaceId}/games/our-moments"
_MAX_ROUND_INDEX = 2 * WISH_DETECTIVE_MAX_ROUNDS_PER_PARTNER - 1


# --- shared ----------------------------------------------------------------------


class CoupleGameEndInput(ApiModel):
    model_config = ConfigDict(extra="forbid")

    game_id: UUID = Field(description="The game this client saw; another id is a conflict.")


def _ensure_games(session: DbSession, authorization: Authorization, *, write: bool) -> None:
    ensure_capability(
        session,
        authorization.space_id,
        Capability.GAMES_COUPLE.value,
        lock_grants=write,
    )


def _no_store(response: Response) -> None:
    response.headers["Cache-Control"] = "private, no-store"


def _other_partner(session: DbSession, context: AuthorizationContext, game: CoupleGame) -> UUID:
    """The second player of a game; games are purged whenever the couple changes."""
    return service.other_member(session, context) or game.started_by


def _turn(game: CoupleGame) -> UUID | None:
    return game.waiting_on_id if game.status == CoupleGameStatus.OPEN.value else None


# --- Who of us ---------------------------------------------------------------------


class WhoOfUsRemoteQuestion(ApiModel):
    question_id: str = Field(description="Client-localized question id.")
    my_answer: UUID | None = Field(description="The partner the reader chose, once answered.")
    partner_answered: bool
    partner_answer: UUID | None = Field(
        description="The partner the other partner chose; only once the reader answered too."
    )
    matches: bool | None = Field(description="Both chose the same partner; once both answered.")


class WhoOfUsRemoteGame(ApiModel):
    id: UUID
    status: CoupleGameStatus
    started_by: UUID
    ended_by: UUID | None
    turn_account_id: UUID | None = Field(
        description="While open: the partner still answering after the other one finished."
    )
    questions: list[WhoOfUsRemoteQuestion]
    my_answered_count: int
    partner_answered_count: int
    revealed_count: int
    agreement_count: int = Field(description="Revealed questions where both chose alike.")
    updated_at: datetime


class WhoOfUsRemoteState(ApiModel):
    game: WhoOfUsRemoteGame | None = None


class WhoOfUsAnswerInput(ApiModel):
    model_config = ConfigDict(extra="forbid")

    game_id: UUID
    question_id: str = Field(min_length=1, max_length=40)
    partner_id: UUID = Field(description="The partner the question applies to.")


def _who_of_us_view(
    session: DbSession, context: AuthorizationContext, game: CoupleGame | None
) -> WhoOfUsRemoteState:
    if game is None or game.payload.who_of_us is None:
        return WhoOfUsRemoteState()
    data = game.payload.who_of_us
    partner = _other_partner(session, context, game)
    mine = data.answers.get(context.account_id, {})
    theirs = data.answers.get(partner, {})
    questions: list[WhoOfUsRemoteQuestion] = []
    for question_id in data.question_ids:
        own = mine.get(question_id)
        other = theirs.get(question_id)
        revealed = own is not None and other is not None
        questions.append(
            WhoOfUsRemoteQuestion(
                question_id=question_id,
                my_answer=own,
                partner_answered=other is not None,
                partner_answer=other if revealed else None,
                matches=(own == other) if revealed else None,
            )
        )
    shown = [question for question in questions if question.matches is not None]
    return WhoOfUsRemoteState(
        game=WhoOfUsRemoteGame(
            id=game.id,
            status=CoupleGameStatus(game.status),
            started_by=game.started_by,
            ended_by=game.ended_by,
            turn_account_id=_turn(game),
            questions=questions,
            my_answered_count=len(mine),
            partner_answered_count=len(theirs),
            revealed_count=len(shown),
            agreement_count=sum(1 for question in shown if question.matches),
            updated_at=game.updated_at,
        )
    )


@router.get(
    _WHO_OF_US,
    response_model=WhoOfUsRemoteState,
    operation_id="getWhoOfUsRemoteGame",
    responses=problem_responses(401, 403, 404),
)
def get_who_of_us_remote_game(
    authorization: Authorization, session: DbSession, response: Response
) -> WhoOfUsRemoteState:
    """The current or last remote Who of us game, as the reader may see it."""
    _ensure_games(session, authorization, write=False)
    _no_store(response)
    game = service.get_game(session, authorization, CoupleGameKind.WHO_OF_US)
    return _who_of_us_view(session, authorization, game)


@router.post(
    _WHO_OF_US,
    response_model=WhoOfUsRemoteState,
    operation_id="startWhoOfUsRemoteGame",
    responses=problem_responses(401, 403, 404, 409),
)
def start_who_of_us_remote_game(
    authorization: Authorization,
    session: DbSession,
    response: Response,
    question_set: Annotated[
        int,
        Query(
            alias="questionSet",
            ge=1,
            description=(
                "Newest question set the client can render. Clients that do not send it "
                "keep the first eight questions; set 2 plays the next five questions of "
                "the Space's themed rotation."
            ),
        ),
    ] = 1,
) -> WhoOfUsRemoteState:
    """Open a remote game; it replaces a finished or ended one."""
    _ensure_games(session, authorization, write=True)
    _no_store(response)
    game = service.start_who_of_us(session, authorization, question_set=question_set)
    return _who_of_us_view(session, authorization, game)


@router.post(
    f"{_WHO_OF_US}/answers",
    response_model=WhoOfUsRemoteState,
    operation_id="answerWhoOfUsRemoteQuestion",
    responses=problem_responses(401, 403, 404, 409, 422),
)
def answer_who_of_us_remote_question(
    body: WhoOfUsAnswerInput,
    authorization: Authorization,
    session: DbSession,
    response: Response,
) -> WhoOfUsRemoteState:
    """Answer one question; an answer cannot be changed afterwards."""
    _ensure_games(session, authorization, write=True)
    _no_store(response)
    game = service.answer_who_of_us(
        session,
        authorization,
        game_id=body.game_id,
        question_id=body.question_id,
        partner_id=body.partner_id,
    )
    return _who_of_us_view(session, authorization, game)


@router.post(
    f"{_WHO_OF_US}/end",
    response_model=WhoOfUsRemoteState,
    operation_id="endWhoOfUsRemoteGame",
    responses=problem_responses(401, 403, 404, 409),
)
def end_who_of_us_remote_game(
    body: CoupleGameEndInput,
    authorization: Authorization,
    session: DbSession,
    response: Response,
) -> WhoOfUsRemoteState:
    """Either partner may end the open game; the revealed answers stay readable."""
    _ensure_games(session, authorization, write=True)
    _no_store(response)
    game = service.end_game(session, authorization, CoupleGameKind.WHO_OF_US, game_id=body.game_id)
    return _who_of_us_view(session, authorization, game)


# --- Wish detective --------------------------------------------------------------


class WishDetectiveWishView(ApiModel):
    wish_id: UUID
    title: str


class WishDetectiveCurrentRound(ApiModel):
    round: int = Field(description="Zero-based round index.")
    giver_id: UUID
    guesser_id: UUID
    phase: WishDetectivePhase
    wish: WishDetectiveWishView | None = Field(
        description=(
            "Only for the giver; absent for the guesser and when the wish is no longer "
            "available (the giver then draws another one for free)."
        )
    )
    skips_left: int = Field(description="Skips the giver has left in this round.")
    clues: list[str] = Field(description="The three clues once given; empty before.")
    guess: str | None = Field(
        default=None,
        description="In the JUDGE phase: the guess the wish giver is deciding on.",
    )


class WishDetectiveRevealedRound(ApiModel):
    round: int
    giver_id: UUID
    guesser_id: UUID
    clues: list[str]
    guess: str | None = Field(description="Absent when the guesser passed.")
    result: WishDetectiveResult
    wish: WishDetectiveWishView | None = Field(
        description="Absent when the wish is no longer available."
    )


class WishDetectiveScore(ApiModel):
    account_id: UUID
    correct_guesses: int


class WishDetectiveRemoteGame(ApiModel):
    id: UUID
    status: CoupleGameStatus
    started_by: UUID
    ended_by: UUID | None
    rounds_total: int
    rounds_played: int
    turn_account_id: UUID | None = Field(description="Whose move it is while the game is open.")
    current: WishDetectiveCurrentRound | None = Field(description="Absent once the game is over.")
    revealed: list[WishDetectiveRevealedRound]
    scores: list[WishDetectiveScore]
    expires_at: datetime | None = Field(
        default=None,
        description="While open: when the game ends on its own, three days after the last move.",
    )
    expired_at: datetime | None = Field(
        default=None,
        description="Set when the game ended on its own because nobody moved in time.",
    )
    updated_at: datetime


class WishDetectiveReadiness(ApiModel):
    """Whether each partner has a wish to play; deliberately never a count."""

    own_wishes_available: bool
    partner_wishes_available: bool


class WishDetectiveRemoteState(ApiModel):
    game: WishDetectiveRemoteGame | None = None
    readiness: WishDetectiveReadiness


class WishDetectiveSkipInput(ApiModel):
    model_config = ConfigDict(extra="forbid")

    game_id: UUID
    round: int = Field(ge=0, le=_MAX_ROUND_INDEX)


class WishDetectiveCluesInput(ApiModel):
    model_config = ConfigDict(extra="forbid")

    game_id: UUID
    round: int = Field(ge=0, le=_MAX_ROUND_INDEX)
    clues: list[Annotated[str, Field(max_length=WISH_DETECTIVE_MAX_CLUE_INPUT)]] = Field(
        min_length=WISH_DETECTIVE_CLUE_COUNT,
        max_length=WISH_DETECTIVE_CLUE_COUNT,
        description="Three single words, none of them part of the wish title.",
    )


class WishDetectiveGuessInput(ApiModel):
    model_config = ConfigDict(extra="forbid")

    game_id: UUID
    round: int = Field(ge=0, le=_MAX_ROUND_INDEX)
    guess: str | None = Field(
        default=None,
        max_length=WISH_DETECTIVE_MAX_GUESS_LENGTH,
        description="The guessed wish; absent or `null` passes the round.",
    )
    judging: bool = Field(
        default=False,
        description=(
            "The client can show the JUDGE phase: a guess that is not an exact match "
            "is then decided by the wish giver instead of judged automatically."
        ),
    )


class WishDetectiveJudgementInput(ApiModel):
    model_config = ConfigDict(extra="forbid")

    game_id: UUID
    round: int = Field(ge=0, le=_MAX_ROUND_INDEX)
    counts: bool = Field(description="The giver accepts the guess as their wish.")


def _wish_detective_view(
    session: DbSession, context: AuthorizationContext, game: CoupleGame | None
) -> WishDetectiveRemoteState:
    ready = service.readiness(session, context)
    readiness = WishDetectiveReadiness(
        own_wishes_available=ready.own_wishes_available,
        partner_wishes_available=ready.partner_wishes_available,
    )
    if game is None or game.payload.wish_detective is None:
        return WishDetectiveRemoteState(readiness=readiness)
    data = game.payload.wish_detective
    partner = _other_partner(session, context, game)

    def guesser_of(giver: UUID) -> UUID:
        return partner if giver == context.account_id else context.account_id

    open_round = (
        data.rounds[-1]
        if game.status == CoupleGameStatus.OPEN.value
        and data.rounds
        and data.rounds[-1].result is None
        else None
    )
    revealed_rounds = [round_ for round_ in data.rounds if round_.result is not None]
    visible = {round_.wish_id for round_ in revealed_rounds}
    if open_round is not None and open_round.giver_id == context.account_id:
        visible.add(open_round.wish_id)
    titles = service.wish_titles(session, context, visible)

    def wish(wish_id: UUID) -> WishDetectiveWishView | None:
        title = titles.get(wish_id)
        return WishDetectiveWishView(wish_id=wish_id, title=title) if title else None

    current = None
    if open_round is not None:
        giving = open_round.giver_id == context.account_id
        phase = service.phase_of(open_round) or WishDetectivePhase.CLUE
        current = WishDetectiveCurrentRound(
            round=len(data.rounds) - 1,
            giver_id=open_round.giver_id,
            guesser_id=guesser_of(open_round.giver_id),
            phase=phase,
            wish=wish(open_round.wish_id) if giving else None,
            skips_left=max(0, WISH_DETECTIVE_SKIPS_PER_ROUND - open_round.skips) if giving else 0,
            clues=list(open_round.clues),
            guess=open_round.guess if phase is WishDetectivePhase.JUDGE else None,
        )
    revealed = [
        WishDetectiveRevealedRound(
            round=index,
            giver_id=round_.giver_id,
            guesser_id=guesser_of(round_.giver_id),
            clues=list(round_.clues),
            guess=round_.guess,
            result=round_.result,
            wish=wish(round_.wish_id),
        )
        for index, round_ in enumerate(data.rounds)
        if round_.result is not None
    ]
    players = [
        game.started_by,
        partner if game.started_by == context.account_id else context.account_id,
    ]
    scores = [
        WishDetectiveScore(
            account_id=player,
            correct_guesses=sum(
                1
                for round_ in revealed
                if round_.guesser_id == player and round_.result is WishDetectiveResult.CORRECT
            ),
        )
        for player in players
    ]
    return WishDetectiveRemoteState(
        game=WishDetectiveRemoteGame(
            id=game.id,
            status=CoupleGameStatus(game.status),
            started_by=game.started_by,
            ended_by=game.ended_by,
            rounds_total=data.rounds_total,
            rounds_played=len(revealed),
            turn_account_id=_turn(game),
            current=current,
            revealed=revealed,
            scores=scores,
            expires_at=game.expires_at,
            expired_at=game.expired_at,
            updated_at=game.updated_at,
        ),
        readiness=readiness,
    )


@router.get(
    _WISH_DETECTIVE,
    response_model=WishDetectiveRemoteState,
    operation_id="getWishDetectiveRemoteGame",
    responses=problem_responses(401, 403, 404),
)
def get_wish_detective_remote_game(
    authorization: Authorization, session: DbSession, response: Response
) -> WishDetectiveRemoteState:
    """The current or last remote Wish detective game, as the reader may see it."""
    _ensure_games(session, authorization, write=False)
    _no_store(response)
    game = service.get_game(session, authorization, CoupleGameKind.WISH_DETECTIVE)
    return _wish_detective_view(session, authorization, game)


@router.post(
    _WISH_DETECTIVE,
    response_model=WishDetectiveRemoteState,
    operation_id="startWishDetectiveRemoteGame",
    responses=problem_responses(401, 403, 404, 409),
)
def start_wish_detective_remote_game(
    authorization: Authorization, session: DbSession, response: Response
) -> WishDetectiveRemoteState:
    """Open a remote game; the opener gives the first clues.

    Each partner needs at least one OPEN wish. Otherwise the
    problem code says who is missing one: `WISH_DETECTIVE_OWN_WISH_MISSING`,
    `WISH_DETECTIVE_PARTNER_WISH_MISSING` or `WISH_DETECTIVE_WISHES_MISSING`.
    """
    _ensure_games(session, authorization, write=True)
    _no_store(response)
    game = service.start_wish_detective(session, authorization)
    return _wish_detective_view(session, authorization, game)


@router.post(
    f"{_WISH_DETECTIVE}/skip",
    response_model=WishDetectiveRemoteState,
    operation_id="skipWishDetectiveRemoteWish",
    responses=problem_responses(401, 403, 404, 409, 422),
)
def skip_wish_detective_remote_wish(
    body: WishDetectiveSkipInput,
    authorization: Authorization,
    session: DbSession,
    response: Response,
) -> WishDetectiveRemoteState:
    """The giver draws another own wish (three times per round)."""
    _ensure_games(session, authorization, write=True)
    _no_store(response)
    game = service.skip_wish(session, authorization, game_id=body.game_id, round_index=body.round)
    return _wish_detective_view(session, authorization, game)


@router.post(
    f"{_WISH_DETECTIVE}/clues",
    response_model=WishDetectiveRemoteState,
    operation_id="submitWishDetectiveRemoteClues",
    responses=problem_responses(401, 403, 404, 409, 422),
)
def submit_wish_detective_remote_clues(
    body: WishDetectiveCluesInput,
    authorization: Authorization,
    session: DbSession,
    response: Response,
) -> WishDetectiveRemoteState:
    """The giver hands three clues to the guesser."""
    _ensure_games(session, authorization, write=True)
    _no_store(response)
    game = service.submit_clues(
        session,
        authorization,
        game_id=body.game_id,
        round_index=body.round,
        clues=list(body.clues),
    )
    return _wish_detective_view(session, authorization, game)


@router.post(
    f"{_WISH_DETECTIVE}/guesses",
    response_model=WishDetectiveRemoteState,
    operation_id="guessWishDetectiveRemoteWish",
    responses=problem_responses(401, 403, 404, 409, 422),
)
def guess_wish_detective_remote_wish(
    body: WishDetectiveGuessInput,
    authorization: Authorization,
    session: DbSession,
    response: Response,
) -> WishDetectiveRemoteState:
    """The guesser guesses (or passes).

    An exact match or a pass is revealed to both. With `judging`, any other
    guess goes to the wish giver, who decides whether it counts.
    """
    _ensure_games(session, authorization, write=True)
    _no_store(response)
    game = service.guess_wish(
        session,
        authorization,
        game_id=body.game_id,
        round_index=body.round,
        guess=body.guess,
        judging=body.judging,
    )
    return _wish_detective_view(session, authorization, game)


@router.post(
    f"{_WISH_DETECTIVE}/judgement",
    response_model=WishDetectiveRemoteState,
    operation_id="judgeWishDetectiveRemoteGuess",
    responses=problem_responses(401, 403, 404, 409, 422),
)
def judge_wish_detective_remote_guess(
    body: WishDetectiveJudgementInput,
    authorization: Authorization,
    session: DbSession,
    response: Response,
) -> WishDetectiveRemoteState:
    """The wish giver decides whether a near-miss guess counts; the round is revealed."""
    _ensure_games(session, authorization, write=True)
    _no_store(response)
    game = service.judge_guess(
        session,
        authorization,
        game_id=body.game_id,
        round_index=body.round,
        counts=body.counts,
    )
    return _wish_detective_view(session, authorization, game)


@router.post(
    f"{_WISH_DETECTIVE}/end",
    response_model=WishDetectiveRemoteState,
    operation_id="endWishDetectiveRemoteGame",
    responses=problem_responses(401, 403, 404, 409),
)
def end_wish_detective_remote_game(
    body: CoupleGameEndInput,
    authorization: Authorization,
    session: DbSession,
    response: Response,
) -> WishDetectiveRemoteState:
    """Either partner may end the open game; revealed rounds stay readable."""
    _ensure_games(session, authorization, write=True)
    _no_store(response)
    game = service.end_game(
        session, authorization, CoupleGameKind.WISH_DETECTIVE, game_id=body.game_id
    )
    return _wish_detective_view(session, authorization, game)


# --- Our moments: "Was war zuerst?" -------------------------------------------------


class OurMomentsOrderMoment(ApiModel):
    """One Moment on the board; its day only once the order is revealed."""

    memory_id: UUID
    image_attachment_id: UUID
    title: str
    effective_date: date | None = Field(
        description="The Moment's day; only after the reveal, never while ordering."
    )


class OurMomentsRevealedPlace(ApiModel):
    memory_id: UUID
    right: bool = Field(description="The Moment lies at its true place on the timeline.")
    true_index: int = Field(description="Zero-based place it belongs to.")


class OurMomentsLastMoveView(ApiModel):
    player_id: UUID
    kind: OurMomentsMoveKind
    memory_id: UUID | None
    index: int | None


class OurMomentsRemoteGame(ApiModel):
    id: UUID
    status: CoupleGameStatus
    started_by: UUID
    ended_by: UUID | None
    turn_account_id: UUID | None = Field(description="Who moves next while the game is open.")
    moves_done: int = Field(description="Send back with the next move; a mismatch is a conflict.")
    moments: list[OurMomentsOrderMoment] = Field(
        description="Every Moment still readable, in the fixed tray order."
    )
    order: list[UUID] = Field(description="The timeline so far, earliest first.")
    agreed_by: UUID | None = Field(
        description="The partner who said the current order fits; the other may confirm."
    )
    last_move: OurMomentsLastMoveView | None
    revealed: list[OurMomentsRevealedPlace] | None = Field(
        description="Once both agreed: for each place of the order, whether it is right."
    )
    right_count: int | None = Field(description="Places remembered right, once revealed.")
    expires_at: datetime | None = Field(
        default=None,
        description="While open: when the game ends on its own, three days after the last move.",
    )
    expired_at: datetime | None = Field(
        default=None,
        description="Set when the game ended on its own because nobody moved in time.",
    )
    updated_at: datetime


class OurMomentsRemoteState(ApiModel):
    game: OurMomentsRemoteGame | None = None


class OurMomentsMoveInput(ApiModel):
    model_config = ConfigDict(extra="forbid")

    game_id: UUID
    moves_done: int = Field(ge=0, le=10_000)
    kind: OurMomentsMoveKind = Field(
        description="PLACE a tray card, MOVE a placed card, or AGREE with the complete order."
    )
    memory_id: UUID | None = Field(default=None, description="The Moment to place or move.")
    index: int | None = Field(
        default=None,
        ge=0,
        lt=OUR_MOMENTS_MAX_CARDS,
        description="Zero-based place on the timeline after the move.",
    )


def _our_moments_view(
    session: DbSession, context: AuthorizationContext, game: CoupleGame | None
) -> OurMomentsRemoteState:
    # A retired Memory board (ended at release) is no current game.
    if game is None or game.payload.our_moments_order is None:
        return OurMomentsRemoteState()
    data = game.payload.our_moments_order
    faces = service.readable_cards(session, context, data)
    revealed_game = game.status == CoupleGameStatus.FINISHED.value
    order = [memory for memory in data.order if memory in faces]
    places: list[OurMomentsRevealedPlace] | None = None
    if revealed_game:
        rights = service.true_positions(order, faces)
        by_day = sorted(order, key=lambda memory: faces[memory].effective_date)
        places = [
            OurMomentsRevealedPlace(memory_id=memory, right=right, true_index=by_day.index(memory))
            for memory, right in zip(order, rights, strict=True)
        ]
    return OurMomentsRemoteState(
        game=OurMomentsRemoteGame(
            id=game.id,
            status=CoupleGameStatus(game.status),
            started_by=game.started_by,
            ended_by=game.ended_by,
            turn_account_id=_turn(game),
            moves_done=data.moves_done,
            moments=[
                OurMomentsOrderMoment(
                    memory_id=card.memory_id,
                    image_attachment_id=card.attachment_id,
                    title=faces[card.memory_id].title,
                    effective_date=faces[card.memory_id].effective_date if revealed_game else None,
                )
                for card in data.cards
                if card.memory_id in faces
            ],
            order=order,
            agreed_by=data.agreed_by,
            last_move=OurMomentsLastMoveView(
                player_id=data.last_move.player_id,
                kind=data.last_move.kind,
                memory_id=data.last_move.memory_id,
                index=data.last_move.index,
            )
            if data.last_move
            else None,
            revealed=places,
            right_count=sum(place.right for place in places) if places is not None else None,
            expires_at=game.expires_at,
            expired_at=game.expired_at,
            updated_at=game.updated_at,
        )
    )


@router.get(
    _OUR_MOMENTS,
    response_model=OurMomentsRemoteState,
    operation_id="getOurMomentsRemoteGame",
    responses=problem_responses(401, 403, 404),
)
def get_our_moments_remote_game(
    authorization: Authorization, session: DbSession, response: Response
) -> OurMomentsRemoteState:
    """The current or last "Was war zuerst?" game; days appear only after the reveal."""
    _ensure_games(session, authorization, write=False)
    _no_store(response)
    game = service.get_game(session, authorization, CoupleGameKind.OUR_MOMENTS)
    return _our_moments_view(session, authorization, game)


@router.post(
    _OUR_MOMENTS,
    response_model=OurMomentsRemoteState,
    operation_id="startOurMomentsRemoteGame",
    responses=problem_responses(401, 403, 404, 409),
)
def start_our_moments_remote_game(
    authorization: Authorization, session: DbSession, response: Response
) -> OurMomentsRemoteState:
    """Lay out 3-5 shared photo Moments from different days; the opener moves first.

    It needs photo Memories from at least three different days that both
    partners may read (`OUR_MOMENTS_MOMENTS_MISSING` otherwise).
    """
    _ensure_games(session, authorization, write=True)
    _no_store(response)
    game = service.start_our_moments(session, authorization)
    return _our_moments_view(session, authorization, game)


@router.post(
    f"{_OUR_MOMENTS}/moves",
    response_model=OurMomentsRemoteState,
    operation_id="moveOurMomentsRemoteMoment",
    responses=problem_responses(401, 403, 404, 409, 422),
)
def move_our_moments_remote_moment(
    body: OurMomentsMoveInput,
    authorization: Authorization,
    session: DbSession,
    response: Response,
) -> OurMomentsRemoteState:
    """One turn: place or move one Moment, or agree that the order fits.

    The order is revealed once one partner agrees and the other confirms
    without a change (`OUR_MOMENTS_ORDER_INCOMPLETE` while a Moment still
    waits in the tray, `OUR_MOMENTS_MOVE_INVALID` for an impossible place).
    """
    _ensure_games(session, authorization, write=True)
    _no_store(response)
    game = service.move_moment(
        session,
        authorization,
        game_id=body.game_id,
        moves_done=body.moves_done,
        kind=body.kind,
        memory_id=body.memory_id,
        index=body.index,
    )
    return _our_moments_view(session, authorization, game)


@router.post(
    f"{_OUR_MOMENTS}/end",
    response_model=OurMomentsRemoteState,
    operation_id="endOurMomentsRemoteGame",
    responses=problem_responses(401, 403, 404, 409),
)
def end_our_moments_remote_game(
    body: CoupleGameEndInput,
    authorization: Authorization,
    session: DbSession,
    response: Response,
) -> OurMomentsRemoteState:
    """Either partner may end the open game; the order so far stays readable."""
    _ensure_games(session, authorization, write=True)
    _no_store(response)
    game = service.end_game(
        session, authorization, CoupleGameKind.OUR_MOMENTS, game_id=body.game_id
    )
    return _our_moments_view(session, authorization, game)
