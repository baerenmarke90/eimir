import { InvitationsApi } from '../api/generated/apis/InvitationsApi';
import type { EmailClaimView } from '../api/generated/models/EmailClaimView';
import type { MembershipView } from '../api/generated/models/MembershipView';
import type { ResolvedInvitationView } from '../api/generated/models/ResolvedInvitationView';
import { Configuration } from './apiConfiguration';
import { markInvitationAccepted } from './connectedMoment';
import { rememberPendingEmail } from './emailReminder';
import { mailRequestLocale, sessionDevice } from './identityFlow';
import { normalizeClientError } from './problemDetails';
import { createReferenceApis } from './referenceFlow';
import type { StoredSession } from './sessionPersistence';

function invitationsApi(apiBaseUrl: string, accessToken?: string) {
  return new InvitationsApi(
    new Configuration({
      basePath: apiBaseUrl,
      ...(accessToken
        ? { headers: { Authorization: `Bearer ${accessToken}` } }
        : {}),
    }),
  );
}

async function normalized<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    throw await normalizeClientError(error);
  }
}

/** Who invites. A code is exchanged for a token here and nowhere else. */
export function resolveInvitation(
  apiBaseUrl: string,
  by: { token: string } | { code: string },
): Promise<ResolvedInvitationView> {
  return normalized(() =>
    invitationsApi(apiBaseUrl).resolveInvitationApiV1InvitationsResolvePost({
      resolveRequest: by,
    }),
  );
}

/** Cloud: one new Account, joined and signed in. The address is only noted. */
export function joinAsNewAccount(
  apiBaseUrl: string,
  input: {
    token: string;
    displayName: string;
    email: string;
    acceptedTermsVersion: string;
  },
): Promise<StoredSession> {
  return normalized(async () => {
    const session = await invitationsApi(
      apiBaseUrl,
    ).joinInvitationApiV1InvitationsJoinPost(
      { joinRequest: { ...input, ...sessionDevice() } },
      mailRequestLocale,
    );
    markInvitationAccepted(session.spaceId);
    rememberPendingEmail(session.account.id);
    return {
      account: session.account,
      tokens: session.tokens,
      spaceId: session.spaceId,
    };
  });
}

export function acceptInvitation(
  apiBaseUrl: string,
  accessToken: string,
  token: string,
): Promise<MembershipView> {
  return normalized(async () => {
    const membership = await invitationsApi(
      apiBaseUrl,
      accessToken,
    ).acceptInvitationApiV1InvitationsAcceptPost({ acceptRequest: { token } });
    markInvitationAccepted(membership.spaceId);
    return membership;
  });
}

export function inspectEmailClaim(
  apiBaseUrl: string,
  token: string,
): Promise<EmailClaimView> {
  return normalized(() =>
    createReferenceApis(
      apiBaseUrl,
    ).auth.inspectEmailClaimApiV1AuthEmailClaimInspectPost({
      tokenOnlyRequest: { token },
    }),
  );
}

export function decideEmailClaim(
  apiBaseUrl: string,
  token: string,
  accept: boolean,
): Promise<void> {
  return normalized(() =>
    createReferenceApis(
      apiBaseUrl,
    ).auth.decideEmailClaimApiV1AuthEmailClaimDecidePost({
      emailClaimDecisionRequest: { token, accept },
    }),
  );
}

export function loadSignupClaims(
  apiBaseUrl: string,
  token: string,
): Promise<EmailClaimView[]> {
  return normalized(() =>
    createReferenceApis(
      apiBaseUrl,
    ).auth.listSignupClaimsApiV1AuthSignupClaimsPost({
      tokenOnlyRequest: { token },
    }),
  );
}

export function noteEmailAddress(
  apiBaseUrl: string,
  accessToken: string,
  email: string,
): Promise<void> {
  return normalized(() =>
    createReferenceApis(
      apiBaseUrl,
      accessToken,
    ).auth.noteEmailApiV1AuthEmailClaimPost(
      { emailRequest: { email } },
      mailRequestLocale,
    ),
  );
}
