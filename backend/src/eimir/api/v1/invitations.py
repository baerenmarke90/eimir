"""Invitations to a space."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Self
from uuid import UUID

from fastapi import APIRouter, Path, Request, status
from pydantic import Field, model_validator

from eimir.api.deps import CurrentAccount, DbSession, Tenant
from eimir.api.errors import problem_responses
from eimir.api.schema import ApiModel
from eimir.api.v1.auth import MAX_DEVICE_NAME, Mail, SessionView, session_view
from eimir.auth import invitation_join
from eimir.core.errors import NotFoundError
from eimir.core.ids import parse_id
from eimir.i18n import request_locale
from eimir.relationship import invitations
from eimir.relationship.invitations import InvitationErrorCode

router = APIRouter(tags=["invitations"])


class InvitationView(ApiModel):
    id: UUID
    expires_at: datetime
    created_at: datetime


class IssuedInvitationView(InvitationView):
    token: str
    """Returned exactly once; only the token hash is stored afterwards."""
    code: str
    """Short form of the same invitation, for reading or dictating. Returned once."""


class ResolveRequest(ApiModel):
    """Exactly one of both. Everything after this call uses the returned token."""

    token: str | None = Field(default=None, max_length=512)
    code: str | None = Field(default=None, max_length=64)

    @model_validator(mode="after")
    def exactly_one(self) -> Self:
        if (self.token is None) == (self.code is None):
            raise ValueError("Send either a token or a code.")
        return self


class ResolvedInvitationView(ApiModel):
    inviter_name: str
    token: str


class JoinRequest(ApiModel):
    token: str = Field(max_length=512)
    display_name: str
    email: str
    accepted_terms_version: str = Field(max_length=64)
    device_name: str = ""
    platform: str = ""


class JoinedSessionView(SessionView):
    space_id: UUID


class AcceptRequest(ApiModel):
    token: str


class MembershipView(ApiModel):
    space_id: UUID
    role: str
    status: str


@router.post(
    "/spaces/{spaceId}/invitations",
    response_model=IssuedInvitationView,
    status_code=status.HTTP_201_CREATED,
    responses=problem_responses(401, 404, 409),
)
def create_invitation(tenant: Tenant, session: DbSession) -> IssuedInvitationView:
    result = invitations.create(session, tenant.space_id, tenant.account)
    return IssuedInvitationView(
        id=result.invitation.id,
        expires_at=result.invitation.expires_at,
        created_at=result.invitation.created_at,
        token=result.token,
        code=result.code,
    )


@router.get(
    "/spaces/{spaceId}/invitations",
    response_model=list[InvitationView],
    responses=problem_responses(401, 404),
)
def list_invitations(tenant: Tenant, session: DbSession) -> list[InvitationView]:
    """Return open invitations without their one-time tokens."""
    return [
        InvitationView(id=e.id, expires_at=e.expires_at, created_at=e.created_at)
        for e in invitations.list_open(session, tenant.space_id)
    ]


@router.delete(
    "/spaces/{spaceId}/invitations/{invitationId}",
    status_code=status.HTTP_204_NO_CONTENT,
    responses=problem_responses(401, 404),
)
def revoke_invitation(
    tenant: Tenant,
    session: DbSession,
    invitation_id_raw: Annotated[str, Path(alias="invitationId")],
) -> None:
    invitation_id = parse_id(invitation_id_raw)
    if invitation_id is None:
        raise NotFoundError("Invitation not found.", InvitationErrorCode.NOT_FOUND)
    invitations.revoke(session, tenant.space_id, invitation_id)


@router.post(
    "/invitations/resolve",
    response_model=ResolvedInvitationView,
    responses=problem_responses(422, 429),
)
def resolve_invitation(
    body: ResolveRequest, request: Request, session: DbSession
) -> ResolvedInvitationView:
    """Show who invites, from a link token or a code, without consuming anything."""
    resolved = invitations.resolve(
        session,
        token=body.token,
        code=body.code,
        client_host=request.client.host if request.client is not None else None,
    )
    return ResolvedInvitationView(inviter_name=resolved.inviter_name, token=resolved.token)


@router.post(
    "/invitations/join",
    response_model=JoinedSessionView,
    status_code=status.HTTP_201_CREATED,
    responses=problem_responses(403, 409, 422, 429, 503),
)
def join_invitation(
    body: JoinRequest, request: Request, session: DbSession, mail: Mail
) -> JoinedSessionView:
    """Create a new Account, join the Space and sign in, in one step (Cloud only).

    The address is only noted and confirmed later. Whether it already belongs
    to an Account is neither looked up nor disclosed.
    """
    joined = invitation_join.join(
        session,
        token=body.token,
        display_name=body.display_name,
        email=body.email,
        accepted_terms_version=body.accepted_terms_version,
        client_host=request.client.host if request.client is not None else None,
        mail=mail,
        locale=request_locale(request.headers.get("accept-language")),
        device_name=body.device_name[:MAX_DEVICE_NAME],
        platform=body.platform,
    )
    view = session_view(joined.signed_in)
    return JoinedSessionView(account=view.account, tokens=view.tokens, space_id=joined.space_id)


@router.post(
    "/invitations/accept",
    response_model=MembershipView,
    status_code=status.HTTP_201_CREATED,
    responses=problem_responses(401, 409, 422, 429),
)
def accept_invitation(
    body: AcceptRequest, account: CurrentAccount, session: DbSession
) -> MembershipView:
    """Accept an invitation.

    This endpoint lives outside ``/spaces/...`` because the caller does not
    know the space yet; the token identifies it.
    """
    invitations.limit_acceptance(session, account)
    membership = invitations.accept(session, body.token, account)
    return MembershipView(
        space_id=membership.space_id,
        role=membership.role,
        status=membership.status,
    )
