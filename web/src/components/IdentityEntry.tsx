import { Browser } from '@capacitor/browser';
import {
  type FormEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import type { AccountView } from '../api/generated/models/AccountView';
import type { AuthCapabilities } from '../api/generated/models/AuthCapabilities';
import type { EmailClaimView } from '../api/generated/models/EmailClaimView';
import type { InstanceAccessStatusAccountCreationEnum } from '../api/generated/models/InstanceAccessStatus';
import type { OidcConnectionView } from '../api/generated/models/OidcConnectionView';
import { isDemoModeConfigured } from '../client/demoMode';
import type { SensitiveEntryToken } from '../client/entryToken';
import { identityBuildVariable } from '../client/identityEnvironment';
import {
  ActiveAccountMismatchError,
  completePasswordRecovery,
  confirmEmailAddress,
  consumeMagicLink,
  consumeSignup,
  joinInvitation,
  registerFromInvitation,
  requestMagicLink,
  requestPasswordRecovery,
  requestSignup,
  revokeUnacceptedSession,
  signInAndJoinInvitation,
} from '../client/identityFlow';
import {
  loadInstanceAccessStatus,
  type RegistrationAvailability,
} from '../client/instanceStatus';
import {
  joinAsNewAccount,
  loadSignupClaims,
  resolveInvitation,
} from '../client/invitations';
import {
  completeOidcSignIn,
  goToProvider,
  startOidcSignIn,
} from '../client/oidcSignIn';
import {
  PasskeyCancelledError,
  PasskeyNotOnDeviceError,
  passkeysAvailable,
  signInWithPasskey,
  usePasskeyProbe,
} from '../client/passkeys';
import {
  ClientProblemError,
  clientProblemKind,
} from '../client/problemDetails';
import type { StoredSession } from '../client/sessionPersistence';
import { useInlineFieldError } from '../client/useInlineFieldError';
import { useTaskActivation } from '../client/useTaskActivation';
import { useTranslation } from '../i18n';
import { cloudLegalDocumentsApply } from '../legal/legalDocuments';
import { isCapacitorNative } from '../pwa';
import { Brand } from './Brand';
import { EmailClaimEntry } from './EmailClaimEntry';
import { InvitationCodeForm } from './InvitationCodeForm';
import { InvitationConfirm } from './InvitationConfirm';
import { LegalFooterLinks } from './LegalDocumentLink';
import { ProblemState } from './ProblemState';
import { ProviderChoices } from './ProviderChoices';
import {
  BUNDLED_TERMS_VERSION,
  TermsAcceptanceField,
} from './TermsAcceptanceField';
import { UiState } from './UiState';

type EntryMode =
  | 'signIn'
  | 'register'
  | 'recoveryRequest'
  | 'magicLinkRequest'
  | 'signupRequest'
  | 'invitationCode'
  /** Cloud: a new person joins with name and address. */
  | 'invitationJoin';
type RegistrationUiState = 'checking' | RegistrationAvailability;
type RegistrationNoticeState = Exclude<RegistrationUiState, 'available'>;
type PendingAction =
  | 'signIn'
  | 'register'
  | 'recoveryRequest'
  | 'recovery'
  | 'magicLinkRequest'
  | 'magicLinkConsume'
  | 'verification'
  | 'signupRequest'
  | 'signupConsume'
  | 'oidcStart'
  | 'oidcConsume'
  | 'join'
  | 'passkey';

/** The person asked what to do with an invitation already knows who sent it. */
type InvitationState =
  | { kind: 'loading' }
  | { kind: 'ready'; inviterName: string }
  | { kind: 'failed'; error: unknown };

const EMAIL_CLAIM_PENDING = 'EMAIL_CLAIM_PENDING';
const TERMS_ACCEPTANCE_REQUIRED = 'TERMS_ACCEPTANCE_REQUIRED';
const TERMS_VERSION_OUTDATED = 'TERMS_VERSION_OUTDATED';

function problemCode(error: unknown): string | null {
  return error instanceof ClientProblemError ? (error.code ?? null) : null;
}

function isTokenExpiredOrInvalidError(error: unknown): boolean {
  if (error instanceof ClientProblemError) {
    if (
      error.code === TERMS_ACCEPTANCE_REQUIRED ||
      error.code === TERMS_VERSION_OUTDATED ||
      error.code === 'REGISTRATION_DISABLED' ||
      error.code === 'MAINTENANCE_MODE' ||
      error.code === 'AUTH_METHOD_DISABLED' ||
      error.kind === 'permission' ||
      error.kind === 'server'
    ) {
      return false;
    }
    return (
      error.code === 'ACTION_TOKEN_INVALID' ||
      error.kind === 'validation' ||
      error.kind === 'notFound' ||
      error.kind === 'conflict'
    );
  }
  return true;
}

// Optional separate Demo deployment; the link is absent when none is configured.
const demoUrl = identityBuildVariable('DEMO_URL').trim().replace(/\/+$/, '');

export function IdentityEntry({
  apiBaseUrl,
  entryToken,
  onEntryTokenCleared,
  onSession,
  onInvitation,
  signedIn = null,
  onJoined,
}: {
  apiBaseUrl: string;
  entryToken: SensitiveEntryToken | null;
  onEntryTokenCleared: () => void;
  onSession: (session: StoredSession) => void;
  onInvitation?: (token: string) => void;
  /** The session that is already active here, for joining with one tap. */
  signedIn?: { account: AccountView; accessToken: string | null } | null;
  onJoined?: (spaceId: string) => void;
}) {
  const { t } = useTranslation();
  usePasskeyProbe();
  const invitationToken =
    entryToken?.kind === 'invitation' ? entryToken.token : null;
  const recoveryToken =
    entryToken?.kind === 'recovery' ? entryToken.token : null;
  const [registrationAvailability, setRegistrationAvailability] =
    useState<RegistrationUiState>('checking');
  const [authCapabilities, setAuthCapabilities] =
    useState<AuthCapabilities | null>(null);
  const [selfServiceSignupAvailable, setSelfServiceSignupAvailable] =
    useState(false);
  const [accountCreation, setAccountCreation] =
    useState<InstanceAccessStatusAccountCreationEnum>('invitation');
  const [oidcConnections, setOidcConnections] = useState<OidcConnectionView[]>(
    [],
  );
  const [oidcSignupAvailable, setOidcSignupAvailable] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [invitation, setInvitation] = useState<InvitationState>({
    kind: 'loading',
  });
  const [invitationAttempt, setInvitationAttempt] = useState(0);
  const [statusAttempt, setStatusAttempt] = useState(0);
  // The answer to a join may be lost after the server already joined.
  const [joinUncertain, setJoinUncertain] = useState(false);
  const [claims, setClaims] = useState<EmailClaimView[] | null>(null);
  const [passkeyMissing, setPasskeyMissing] = useState(false);
  const [failedAction, setFailedAction] = useState<PendingAction | null>(null);
  const [pendingConnection, setPendingConnection] = useState<string | null>(
    null,
  );
  const [termsOfUseVersion, setTermsOfUseVersion] = useState<string | null>(
    null,
  );
  const [awaitingTermsAcceptance, setAwaitingTermsAcceptance] = useState(false);
  const localPasswordEnabled = authCapabilities?.localPassword ?? true;
  const magicLinkEnabled = authCapabilities?.magicLink ?? true;
  const [mode, setMode] = useState<EntryMode>(
    invitationToken ? 'invitationJoin' : 'signIn',
  );
  const [recoveryRequested, setRecoveryRequested] = useState(false);
  const [magicLinkRequested, setMagicLinkRequested] = useState(false);
  const [signupRequested, setSignupRequested] = useState(false);
  // The address typed on this device for the last mail request; kept in memory
  // only so a resend needs no retyping.
  const requestedEmail = useRef('');
  const [mailRequestCount, setMailRequestCount] = useState(0);
  const [focusRequest, setFocusRequest] = useState(0);
  const [verificationDismissed, setVerificationDismissed] = useState(false);
  const [verificationSucceeded, setVerificationSucceeded] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [activeError, setActiveError] = useState<unknown>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(
    null,
  );
  const processedEntryToken = useRef<string | null>(null);
  const entryKey = JSON.stringify([
    apiBaseUrl,
    entryToken?.kind ?? mode,
    entryToken?.token,
    entryToken?.kind === 'signup' ? entryToken.invitationToken : null,
  ]);
  const captureOwnership = useTaskActivation(true, entryKey);
  const pendingOwner = useRef<(() => boolean) | null>(null);
  const emailInputRef = useRef<HTMLInputElement>(null);
  const cardRef = useRef<HTMLElement>(null);
  const shouldFocusInput = useRef(false);
  const neutralMailStatusRef = useRef<HTMLDivElement>(null);

  const discardSession = useCallback(
    (session: StoredSession) => {
      void revokeUnacceptedSession(apiBaseUrl, session);
    },
    [apiBaseUrl],
  );

  const runAction = useCallback(
    async <T,>(
      action: PendingAction,
      operation: () => Promise<T>,
      onSuccess: (result: T) => void,
      onStaleSuccess?: (result: T) => void,
    ): Promise<void> => {
      if (pendingOwner.current?.()) return;
      const isCurrent = captureOwnership();
      pendingOwner.current = isCurrent;
      setActiveError(null);
      setFailedAction(null);
      setPendingAction(action);
      try {
        const result = await operation();
        if (!isCurrent()) {
          onStaleSuccess?.(result);
          return;
        }
        setPendingAction(null);
        onSuccess(result);
      } catch (error) {
        if (!isCurrent()) return;
        setActiveError(error);
        setFailedAction(action);
        if (
          action === 'join' &&
          !(
            error instanceof ClientProblemError &&
            error.status !== undefined &&
            error.status < 500
          )
        )
          setJoinUncertain(true);
        setPendingAction(null);
        setPendingConnection(null);
      } finally {
        if (pendingOwner.current === isCurrent) pendingOwner.current = null;
      }
    },
    [captureOwnership],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: invitationAttempt repeats the read after a retry
  useEffect(() => {
    if (!invitationToken) return;
    let current = true;
    setInvitation({ kind: 'loading' });
    resolveInvitation(apiBaseUrl, { token: invitationToken }).then(
      ({ inviterName }) =>
        current && setInvitation({ kind: 'ready', inviterName }),
      (error) => current && setInvitation({ kind: 'failed', error }),
    );
    return () => {
      current = false;
    };
  }, [apiBaseUrl, invitationToken, invitationAttempt]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: statusAttempt repeats the read after a retry
  useEffect(() => {
    let cancelled = false;
    setRegistrationAvailability('checking');
    void loadInstanceAccessStatus(apiBaseUrl).then((result) => {
      if (cancelled) return;
      setRegistrationAvailability(result.availability);
      setAuthCapabilities(result.auth);
      setSelfServiceSignupAvailable(result.selfServiceSignupAvailable);
      setAccountCreation(result.accountCreation);
      setTermsOfUseVersion(result.termsOfUseVersion);
      setOidcConnections(result.oidcConnections ?? []);
      setOidcSignupAvailable(Boolean(result.oidcSignupAvailable));
      // A new person joins directly on Cloud and registers on Self-Hosted.
      // An unreachable status decides nothing; the invitation waits for a retry.
      if (
        !result.selfServiceSignupAvailable &&
        result.availability !== 'unreachable'
      )
        setMode((current) =>
          current !== 'invitationJoin'
            ? current
            : result.auth && !result.auth.localPassword && result.auth.magicLink
              ? 'magicLinkRequest'
              : result.availability === 'available'
                ? 'register'
                : 'signIn',
        );
      if (
        result.availability !== 'unreachable' &&
        result.auth &&
        !result.auth.localPassword &&
        result.auth.magicLink
      ) {
        setMode((currentMode) =>
          currentMode === 'signIn' ||
          currentMode === 'recoveryRequest' ||
          currentMode === 'register'
            ? 'magicLinkRequest'
            : currentMode,
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, [apiBaseUrl, statusAttempt]);

  useEffect(() => {
    if (mode === 'register' && registrationAvailability !== 'available') {
      setMode('signIn');
    }
  }, [mode, registrationAvailability]);

  useEffect(() => {
    if (mode === 'signupRequest' && !selfServiceSignupAvailable) {
      setMode(localPasswordEnabled ? 'signIn' : 'magicLinkRequest');
    }
  }, [mode, selfServiceSignupAvailable, localPasswordEnabled]);

  useEffect(() => {
    if (
      !localPasswordEnabled &&
      mode !== 'magicLinkRequest' &&
      mode !== 'invitationCode' &&
      mode !== 'invitationJoin' &&
      !(mode === 'signupRequest' && selfServiceSignupAvailable)
    ) {
      setMode('magicLinkRequest');
    }
  }, [localPasswordEnabled, mode, selfServiceSignupAvailable]);

  useEffect(() => {
    if (!entryToken) return;
    const isCurrent = captureOwnership();
    // Start after StrictMode's setup/cleanup replay so a one-use proof is not
    // consumed by an already obsolete activation.
    void Promise.resolve().then(() => {
      if (!isCurrent() || processedEntryToken.current === entryKey) return;
      processedEntryToken.current = entryKey;
      const { token } = entryToken;
      if (entryToken.kind === 'magicLink') {
        void runAction(
          'magicLinkConsume',
          () => consumeMagicLink(apiBaseUrl, token),
          onSession,
          discardSession,
        );
      } else if (entryToken.kind === 'emailVerification') {
        setVerificationSucceeded(false);
        void runAction(
          'verification',
          () => confirmEmailAddress(apiBaseUrl, token),
          () => setVerificationSucceeded(true),
        );
      } else if (entryToken.kind === 'oidc') {
        if (entryToken.providerError || !entryToken.code) {
          // The person declined or closed the provider: back to the form, quietly.
          onEntryTokenCleared();
          return;
        }
        const { connectionId, code } = entryToken;
        void runAction(
          'oidcConsume',
          () => completeOidcSignIn(apiBaseUrl, connectionId, code, token),
          onSession,
          discardSession,
        );
      } else if (entryToken.kind === 'signup') {
        void runAction(
          'signupConsume',
          async () => {
            const result = await (entryToken.invitationToken
              ? consumeSignup(apiBaseUrl, token, entryToken.invitationToken)
              : consumeSignup(apiBaseUrl, token));
            return {
              account: result.account,
              tokens: result.tokens,
              ...(result.spaceId ? { spaceId: result.spaceId } : {}),
            };
          },
          onSession,
          discardSession,
        );
      }
    });
  }, [
    apiBaseUrl,
    captureOwnership,
    discardSession,
    entryKey,
    entryToken,
    onEntryTokenCleared,
    onSession,
    runAction,
  ]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: focusRequest re-runs the focus after a restart inside the same mode
  useEffect(() => {
    if (shouldFocusInput.current && mode) {
      shouldFocusInput.current = false;
      emailInputRef.current?.focus();
    }
  }, [mode, focusRequest]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: mailRequestCount moves focus back to the notice after a resend
  useEffect(() => {
    if (signupRequested || magicLinkRequested || recoveryRequested) {
      neutralMailStatusRef.current?.focus();
    }
  }, [
    signupRequested,
    magicLinkRequested,
    recoveryRequested,
    mailRequestCount,
  ]);

  useEffect(() => {
    if (problemCode(activeError) === TERMS_ACCEPTANCE_REQUIRED) {
      setAwaitingTermsAcceptance(true);
    }
  }, [activeError]);

  // Each step replaces the card, so the new heading is announced and focused.
  const step =
    claims !== null
      ? 'claims'
      : invitationToken && invitation.kind !== 'loading'
        ? `${invitation.kind}:${registrationAvailability === 'checking'}`
        : null;
  useEffect(() => {
    if (!step) return;
    const heading = cardRef.current?.querySelector('h2');
    if (!heading) return;
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }, [step]);

  // The mailbox owner decides; nothing was redeemed yet.
  useEffect(() => {
    if (
      problemCode(activeError) !== EMAIL_CLAIM_PENDING ||
      entryToken?.kind !== 'signup'
    )
      return;
    let current = true;
    loadSignupClaims(apiBaseUrl, entryToken.token).then(
      (list) => {
        if (!current) return;
        setClaims(list);
        setActiveError(null);
      },
      (error) => current && setActiveError(error),
    );
    return () => {
      current = false;
    };
  }, [activeError, apiBaseUrl, entryToken]);

  function switchMode(nextMode: EntryMode) {
    if (nextMode === mode) {
      // Tapping the active tab restarts a mode that shows the mailbox notice
      // instead of leaving the person on a dead end.
      const showsNotice =
        (mode === 'magicLinkRequest' && magicLinkRequested) ||
        (mode === 'signupRequest' && signupRequested) ||
        (mode === 'recoveryRequest' && recoveryRequested);
      if (showsNotice) restartMailRequest();
      return;
    }
    setRecoveryRequested(false);
    setMagicLinkRequested(false);
    setSignupRequested(false);
    if (
      !localPasswordEnabled &&
      nextMode !== 'magicLinkRequest' &&
      nextMode !== 'invitationCode' &&
      nextMode !== 'invitationJoin' &&
      !(nextMode === 'signupRequest' && selfServiceSignupAvailable)
    ) {
      return;
    }
    setActiveError(null);
    setValidationError(null);
    setPendingAction(null);
    shouldFocusInput.current = true;
    setMode(nextMode);
  }

  function discardEntryToken() {
    setActiveError(null);
    setVerificationDismissed(true);
    onEntryTokenCleared();
  }

  function requireMatchingPasswords(data: FormData): string | null {
    const password = String(data.get('password'));
    const confirmation = String(data.get('passwordConfirmation'));
    if (password !== confirmation) {
      setValidationError(t('identity.passwordMismatch'));
      return null;
    }
    setValidationError(null);
    return password;
  }

  function submitSignIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const email = String(data.get('email'));
    const password = String(data.get('password'));
    void runAction(
      'signIn',
      () =>
        signInAndJoinInvitation(apiBaseUrl, email, password, invitationToken),
      onSession,
      discardSession,
    );
  }

  function submitRegistration(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (registrationAvailability !== 'available') {
      setValidationError(t('identity.registrationUnavailable'));
      return;
    }
    const data = new FormData(event.currentTarget);
    const password = requireMatchingPasswords(data);
    if (!password) return;
    if (!invitationToken) {
      setActiveError(new Error(t('identity.invitationMissing')));
      return;
    }
    const displayName = String(data.get('displayName'));
    const email = String(data.get('email'));
    void runAction(
      'register',
      () =>
        registerFromInvitation(
          apiBaseUrl,
          displayName,
          email,
          password,
          invitationToken,
        ),
      onSession,
      discardSession,
    );
  }

  function sendRecoveryRequest(email: string) {
    requestedEmail.current = email;
    void runAction(
      'recoveryRequest',
      () => requestPasswordRecovery(apiBaseUrl, email),
      () => {
        setRecoveryRequested(true);
        setMailRequestCount((count) => count + 1);
      },
    );
  }

  function submitRecoveryRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    sendRecoveryRequest(String(data.get('email')));
  }

  function submitRecovery(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const password = requireMatchingPasswords(data);
    if (!password) return;
    if (!recoveryToken) {
      setActiveError(new Error(t('identity.recoveryMissing')));
      return;
    }
    void runAction(
      'recovery',
      () => completePasswordRecovery(apiBaseUrl, recoveryToken, password),
      onSession,
      discardSession,
    );
  }

  function sendMagicLinkRequest(email: string) {
    requestedEmail.current = email;
    void runAction(
      'magicLinkRequest',
      () =>
        // Closed registration does not keep an existing person from joining.
        invitationToken && accountCreation === 'self_service'
          ? requestSignup(apiBaseUrl, email, invitationToken)
          : selfServiceSignupAvailable
            ? requestSignup(apiBaseUrl, email)
            : requestMagicLink(apiBaseUrl, email),
      () => {
        setMagicLinkRequested(true);
        setMailRequestCount((count) => count + 1);
      },
    );
  }

  function submitMagicLinkRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    sendMagicLinkRequest(String(data.get('email')));
  }

  function sendSignupRequest(email: string) {
    requestedEmail.current = email;
    void runAction(
      'signupRequest',
      () => requestSignup(apiBaseUrl, email, null, acceptedTermsVersion),
      () => {
        setSignupRequested(true);
        setMailRequestCount((count) => count + 1);
      },
    );
  }

  function submitSignupRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    sendSignupRequest(String(data.get('email')));
  }

  /** Back to the empty form, with the keyboard opened because the person chose to type. */
  function restartMailRequest() {
    setActiveError(null);
    setFailedAction(null);
    setRecoveryRequested(false);
    setMagicLinkRequested(false);
    setSignupRequested(false);
    requestedEmail.current = '';
    shouldFocusInput.current = true;
    setFocusRequest((count) => count + 1);
  }

  function continueWithProvider(connectionId: string, signup: boolean) {
    setPendingConnection(connectionId);
    void runAction(
      'oidcStart',
      () =>
        startOidcSignIn(apiBaseUrl, connectionId, {
          signup,
          acceptedTermsVersion: termsAccepted ? acceptedTermsVersion : null,
          invitationToken,
        }),
      goToProvider,
    );
  }

  const decision = useRef<
    { claimId: string } | { separateAccount: true } | undefined
  >(undefined);

  function redeemSignup(acceptedVersion?: string) {
    if (entryToken?.kind !== 'signup') return;
    const { token, invitationToken: boundInvitation } = entryToken;
    setClaims(null);
    void runAction(
      'signupConsume',
      async () => {
        const result = await consumeSignup(
          apiBaseUrl,
          token,
          boundInvitation,
          acceptedVersion,
          decision.current,
        );
        return {
          account: result.account,
          tokens: result.tokens,
          ...(result.spaceId ? { spaceId: result.spaceId } : {}),
        };
      },
      onSession,
      discardSession,
    );
  }

  function submitJoin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!invitationToken) return;
    const data = new FormData(event.currentTarget);
    void runAction(
      'join',
      () =>
        joinAsNewAccount(apiBaseUrl, {
          token: invitationToken,
          displayName: String(data.get('displayName')),
          email: String(data.get('email')),
          acceptedTermsVersion: acceptedTermsVersion ?? BUNDLED_TERMS_VERSION,
        }),
      onSession,
      // The only way into a new Account: never thrown away as stale.
      onSession,
    );
  }

  function continueWithPasskey() {
    setPasskeyMissing(false);
    void runAction(
      'passkey',
      async () => {
        try {
          const session = await signInWithPasskey(apiBaseUrl);
          if (!invitationToken) return session;
          const { spaceId } = await joinInvitation(
            apiBaseUrl,
            session,
            invitationToken,
          );
          return { ...session, spaceId };
        } catch (error) {
          if (error instanceof PasskeyCancelledError) return null;
          if (error instanceof PasskeyNotOnDeviceError) {
            setPasskeyMissing(true);
            return null;
          }
          throw error;
        }
      },
      (session) => {
        if (session) onSession(session);
      },
      (session) => {
        if (session) discardSession(session);
      },
    );
  }

  function submitSignupAcceptance(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    redeemSignup(acceptedTermsVersion ?? BUNDLED_TERMS_VERSION);
  }

  const inviterName = invitation.kind === 'ready' ? invitation.inviterName : '';
  const showsVerification =
    entryToken?.kind === 'emailVerification' && !verificationDismissed;
  // The text shown is the bundled text; only that exact version may be accepted.
  const termsOutdated =
    termsOfUseVersion !== null && termsOfUseVersion !== BUNDLED_TERMS_VERSION;
  const acceptedTermsVersion = termsOutdated ? null : termsOfUseVersion;
  const asksForTerms = acceptedTermsVersion !== null;
  // The Android app runs a provider in the system browser tab when the server
  // registered its native callback, and passkeys through Credential Manager.
  const native = isCapacitorNative();
  const passkeyOffered =
    passkeysAvailable() &&
    authCapabilities?.passkey !== false &&
    mode !== 'signupRequest' &&
    mode !== 'invitationJoin';
  const providerBusy = pendingAction !== null;
  function providerChoices(options: {
    signup: boolean;
    needsTerms: boolean;
    dividerKey: 'identity.dividerEmailLink' | 'identity.dividerOr';
    passkey: boolean;
    show?: boolean;
  }) {
    // Until the instance status arrives, the mode and the methods are unknown.
    if (registrationAvailability === 'checking') return null;
    const connections =
      options.show === false
        ? []
        : native
          ? oidcConnections.filter((connection) => connection.nativeAvailable)
          : oidcConnections;
    if (connections.length === 0 && !(options.passkey && passkeyOffered))
      return null;
    const blockedByTerms = options.needsTerms && !termsAccepted;
    return (
      <ProviderChoices
        connections={connections}
        signup={options.signup}
        disabled={providerBusy || blockedByTerms}
        pendingConnection={pendingConnection}
        onProvider={(id) => continueWithProvider(id, options.signup)}
        passkey={options.passkey && passkeyOffered}
        passkeyPending={pendingAction === 'passkey'}
        onPasskey={continueWithPasskey}
        dividerKey={options.dividerKey}
        notice={
          passkeyMissing && options.passkey
            ? t('identity.passkeyNoneOnDevice')
            : null
        }
      />
    );
  }
  const providerTermsHint = (needsTerms: boolean) =>
    needsTerms && !termsAccepted && oidcConnections.length > 0 ? (
      <p className="login-hint">{t('identity.providerTermsFirst')}</p>
    ) : null;
  const outdatedTerms = (
    <div className="inline-message" role="status">
      <strong>{t('legal.outdatedTitle')}</strong>
      <span>{t('legal.outdatedBody')}</span>
      <button type="button" onClick={() => window.location.reload()}>
        {t('legal.reload')}
      </button>
    </div>
  );

  return (
    <main className="login-shell">
      <section className="login-intro" aria-labelledby="welcome-heading">
        <Brand />
        <div className="login-intro-content">
          <h1 id="welcome-heading">{t('login.introHeading')}</h1>
          <p>{t('login.introBody')}</p>
        </div>
        <div className="entry-illustration" aria-hidden="true">
          <span className="entry-orbit entry-orbit-large" />
          <span className="entry-orbit entry-orbit-small" />
          <span className="entry-illustration-heart">♡</span>
        </div>
      </section>

      <div className="login-panel">
        {/* Until the instance status arrives the available sign-in methods are
            unknown; showing a guess would flip the card once they are. */}
        {registrationAvailability === 'checking' && !entryToken ? null : (
          <section
            ref={cardRef}
            className="login-card"
            aria-label={t('identity.entryAria')}
          >
            {activeError instanceof ActiveAccountMismatchError ? (
              <>
                <UiState
                  kind="error"
                  title={t('identity.activeAccountTitle')}
                  body={t('identity.activeAccountBody')}
                />
                <button type="button" onClick={discardEntryToken}>
                  {t('identity.returnToActiveAccount')}
                </button>
              </>
            ) : entryToken?.kind === 'emailClaim' ? (
              <EmailClaimEntry
                apiBaseUrl={apiBaseUrl}
                token={entryToken.token}
                onClose={onEntryTokenCleared}
              />
            ) : mode === 'invitationCode' && onInvitation ? (
              <InvitationCodeForm
                apiBaseUrl={apiBaseUrl}
                onResolved={({ token }) => onInvitation(token)}
                onBack={() => {
                  if (invitationToken) {
                    onEntryTokenCleared();
                    return;
                  }
                  switchMode(
                    localPasswordEnabled ? 'signIn' : 'magicLinkRequest',
                  );
                }}
              />
            ) : invitationToken && invitation.kind === 'loading' ? (
              <UiState kind="loading" title={t('invitationEntry.loading')} />
            ) : invitationToken && invitation.kind === 'failed' ? (
              <InvitationFailed
                error={invitation.error}
                onRetry={() => setInvitationAttempt((value) => value + 1)}
                onCode={
                  onInvitation ? () => setMode('invitationCode') : undefined
                }
                onClose={onEntryTokenCleared}
              />
            ) : invitationToken && signedIn && !signedIn.accessToken ? (
              <>
                <UiState kind="loading" title={t('invitationEntry.loading')} />
                <button
                  type="button"
                  className="secondary"
                  onClick={onEntryTokenCleared}
                >
                  {t('invitationEntry.notNow')}
                </button>
              </>
            ) : invitationToken && signedIn?.accessToken && onJoined ? (
              <InvitationConfirm
                apiBaseUrl={apiBaseUrl}
                accessToken={signedIn.accessToken}
                accountName={signedIn.account.displayName}
                inviterName={inviterName}
                token={invitationToken}
                onJoined={onJoined}
                onClose={onEntryTokenCleared}
              />
            ) : invitationToken &&
              registrationAvailability === 'unreachable' ? (
              <>
                <ProblemState
                  error={new ClientProblemError('offline')}
                  onRetry={() => setStatusAttempt((value) => value + 1)}
                />
                <button
                  type="button"
                  className="secondary"
                  onClick={onEntryTokenCleared}
                >
                  {t('invitationEntry.notNow')}
                </button>
              </>
            ) : invitationToken && registrationAvailability === 'checking' ? (
              <UiState kind="loading" title={t('invitationEntry.loading')} />
            ) : entryToken?.kind === 'oidc' ? (
              activeError ? (
                <>
                  {problemCode(activeError) === TERMS_VERSION_OUTDATED ? (
                    outdatedTerms
                  ) : (
                    <UiState
                      kind="error"
                      title={t(oidcFailureKeys(problemCode(activeError)).title)}
                      body={t(oidcFailureKeys(problemCode(activeError)).body)}
                    />
                  )}
                  <BackToSignIn onClick={discardEntryToken} />
                </>
              ) : (
                <UiState kind="loading" title={t('identity.oidcOpening')} />
              )
            ) : entryToken?.kind === 'magicLink' ? (
              activeError ? (
                <>
                  <UiState
                    kind="error"
                    title={t('identity.magicLinkFailedTitle')}
                    body={t('identity.magicLinkFailedBody')}
                  />
                  <BackToSignIn onClick={discardEntryToken} />
                </>
              ) : (
                <UiState
                  kind="loading"
                  title={t('identity.magicLinkOpening')}
                />
              )
            ) : showsVerification ? (
              verificationSucceeded ? (
                <>
                  <div
                    className="inline-message inline-message-success"
                    role="status"
                  >
                    <strong>{t('identity.verificationCompleteTitle')}</strong>
                    <span>{t('identity.verificationCompleteBody')}</span>
                  </div>
                  <button type="button" onClick={discardEntryToken}>
                    {t('identity.backToSignIn')}
                  </button>
                </>
              ) : activeError ? (
                <>
                  <UiState
                    kind="error"
                    title={t('identity.verificationFailedTitle')}
                    body={t('identity.verificationFailedBody')}
                  />
                  <BackToSignIn onClick={discardEntryToken} />
                </>
              ) : (
                <UiState
                  kind="loading"
                  title={t('identity.verificationOpening')}
                />
              )
            ) : recoveryToken ? (
              <>
                <div>
                  <p className="eyebrow">{t('identity.recoveryEyebrow')}</p>
                  <h2 id="identity-entry-heading">
                    {t('identity.recoveryTitle')}
                  </h2>
                  <p className="muted">{t('identity.recoveryBody')}</p>
                </div>
                <form
                  onSubmit={submitRecovery}
                  className="form-grid login-form"
                >
                  <PasswordFields />
                  <button
                    type="submit"
                    disabled={pendingAction === 'recovery'}
                    aria-busy={pendingAction === 'recovery'}
                  >
                    {pendingAction === 'recovery'
                      ? t('identity.recoverySaving')
                      : t('identity.recoverySave')}
                  </button>
                </form>
              </>
            ) : entryToken?.kind === 'signup' && claims ? (
              <>
                <div className="entry-heading">
                  <h2 id="identity-entry-heading">
                    {t('invitationEntry.claimChoiceTitle')}
                  </h2>
                  <p className="muted">
                    {t('invitationEntry.claimChoiceBody')}
                  </p>
                  <p className="muted">{t('invitationEntry.claimWarning')}</p>
                </div>
                <div className="form-grid">
                  {claims.map((claim) => (
                    <button
                      key={claim.id}
                      type="button"
                      className="secondary"
                      onClick={() => {
                        decision.current = { claimId: claim.id };
                        redeemSignup();
                      }}
                    >
                      {claim.partnerName
                        ? t('invitationEntry.claimChoiceUsePartner', {
                            name: claim.accountName,
                            partner: claim.partnerName,
                          })
                        : t('invitationEntry.claimChoiceUse', {
                            name: claim.accountName,
                          })}
                    </button>
                  ))}
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => {
                      decision.current = { separateAccount: true };
                      redeemSignup();
                    }}
                  >
                    {t('invitationEntry.claimChoiceSeparate')}
                  </button>
                </div>
                <BackToSignIn onClick={discardEntryToken} />
              </>
            ) : entryToken?.kind === 'signup' &&
              problemCode(activeError) === EMAIL_CLAIM_PENDING ? (
              <UiState kind="loading" title={t('identity.signupOpening')} />
            ) : entryToken?.kind === 'signup' ? (
              awaitingTermsAcceptance &&
              (!activeError ||
                problemCode(activeError) === TERMS_ACCEPTANCE_REQUIRED) ? (
                termsOutdated ? (
                  outdatedTerms
                ) : (
                  <>
                    <div>
                      <p className="eyebrow">{t('legal.pendingEyebrow')}</p>
                      <h2 id="identity-entry-heading">
                        {t('legal.pendingTitle')}
                      </h2>
                      <p className="muted">{t('legal.pendingBody')}</p>
                    </div>
                    <form
                      onSubmit={submitSignupAcceptance}
                      className="form-grid login-form"
                    >
                      <TermsAcceptanceField />
                      <button
                        type="submit"
                        disabled={pendingAction === 'signupConsume'}
                        aria-busy={pendingAction === 'signupConsume'}
                      >
                        {pendingAction === 'signupConsume'
                          ? t('legal.creatingAccount')
                          : t('legal.createAccount')}
                      </button>
                    </form>
                    <BackToSignIn onClick={discardEntryToken} />
                  </>
                )
              ) : activeError ? (
                <>
                  {problemCode(activeError) === TERMS_VERSION_OUTDATED ? (
                    outdatedTerms
                  ) : isTokenExpiredOrInvalidError(activeError) ? (
                    <UiState
                      kind="error"
                      title={t('identity.signupFailedTitle')}
                      body={t('identity.signupFailedBody')}
                    />
                  ) : (
                    <ProblemState error={activeError} />
                  )}
                  <BackToSignIn onClick={discardEntryToken} />
                </>
              ) : (
                <UiState kind="loading" title={t('identity.signupOpening')} />
              )
            ) : (
              <>
                {selfServiceSignupAvailable && !invitationToken ? (
                  // biome-ignore lint/a11y/useSemanticElements: ARIA button group pattern for entry mode switcher
                  <div
                    className="entry-mode-toggle"
                    role="group"
                    aria-label={t('identity.entryModesAria')}
                  >
                    <button
                      type="button"
                      className={`entry-mode-btn ${
                        mode !== 'signupRequest' ? 'active' : ''
                      }`}
                      aria-pressed={mode !== 'signupRequest'}
                      onClick={() =>
                        switchMode(
                          localPasswordEnabled ? 'signIn' : 'magicLinkRequest',
                        )
                      }
                    >
                      {t('login.heading')}
                    </button>
                    <button
                      type="button"
                      className={`entry-mode-btn ${
                        mode === 'signupRequest' ? 'active' : ''
                      }`}
                      aria-pressed={mode === 'signupRequest'}
                      onClick={() => switchMode('signupRequest')}
                    >
                      {t('identity.startTogether')}
                    </button>
                  </div>
                ) : null}

                {mode === 'invitationJoin' ? (
                  <>
                    <div className="entry-heading">
                      <p className="eyebrow">{t('invitationEntry.eyebrow')}</p>
                      <h2 id="identity-entry-heading">
                        {t('invitationEntry.title', { name: inviterName })}
                      </h2>
                      <p className="muted">{t('invitationEntry.body')}</p>
                    </div>
                    {termsOutdated ? (
                      outdatedTerms
                    ) : (
                      <form
                        onSubmit={submitJoin}
                        className="form-grid login-form"
                      >
                        {asksForTerms ? (
                          <TermsAcceptanceField
                            checked={termsAccepted}
                            onChange={setTermsAccepted}
                          />
                        ) : null}
                        {providerTermsHint(asksForTerms)}
                        {providerChoices({
                          signup: true,
                          needsTerms: asksForTerms,
                          dividerKey: 'identity.dividerOr',
                          passkey: false,
                        })}
                        <NameField />
                        <EmailField inputRef={emailInputRef} />
                        <p className="login-hint">
                          {t('invitationEntry.emailHelp')}
                        </p>
                        <button
                          type="submit"
                          disabled={pendingAction !== null}
                          aria-busy={pendingAction === 'join'}
                        >
                          {t(
                            pendingAction === 'join'
                              ? 'invitationEntry.joining'
                              : 'invitationEntry.join',
                          )}
                        </button>
                      </form>
                    )}
                    <button
                      type="button"
                      className="tertiary"
                      onClick={() => switchMode('magicLinkRequest')}
                    >
                      {t('invitationEntry.haveAccount')}
                    </button>
                  </>
                ) : mode === 'signupRequest' ? (
                  <>
                    <div className="entry-heading entry-heading-quiet">
                      <p className="eyebrow">
                        {t('identity.startTogetherEyebrow')}
                      </p>
                      <h2 id="identity-entry-heading">
                        {t('identity.startTogetherTitle')}
                      </h2>
                      <p className="muted">{t('identity.startTogetherBody')}</p>
                    </div>
                    {signupRequested ? (
                      <>
                        <NeutralMailResult statusRef={neutralMailStatusRef} />
                        <MailRequestedActions
                          pending={pendingAction === 'signupRequest'}
                          pendingLabel={t('identity.startTogetherPending')}
                          onResend={() =>
                            sendSignupRequest(requestedEmail.current)
                          }
                          onOtherAddress={restartMailRequest}
                        />
                      </>
                    ) : termsOutdated ? (
                      outdatedTerms
                    ) : (
                      <form
                        onSubmit={submitSignupRequest}
                        className="form-grid login-form"
                      >
                        {asksForTerms ? (
                          <TermsAcceptanceField
                            checked={termsAccepted}
                            onChange={setTermsAccepted}
                          />
                        ) : null}
                        {oidcSignupAvailable
                          ? providerTermsHint(asksForTerms)
                          : null}
                        {providerChoices({
                          signup: true,
                          needsTerms: asksForTerms,
                          dividerKey: 'identity.dividerEmailLink',
                          passkey: false,
                          show: oidcSignupAvailable,
                        })}
                        <EmailField inputRef={emailInputRef} />
                        <button
                          type="submit"
                          disabled={pendingAction === 'signupRequest'}
                          aria-busy={pendingAction === 'signupRequest'}
                        >
                          {pendingAction === 'signupRequest'
                            ? t('identity.startTogetherPending')
                            : t('identity.startTogetherSubmit')}
                        </button>
                        {oidcSignupAvailable && passkeysAvailable() ? (
                          <p className="login-hint">
                            {t('identity.passkeyLaterHint')}
                          </p>
                        ) : null}
                      </form>
                    )}
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => {
                        setSignupRequested(false);
                        switchMode(
                          localPasswordEnabled ? 'signIn' : 'magicLinkRequest',
                        );
                      }}
                    >
                      {t('identity.alreadyRegistered')}
                    </button>
                  </>
                ) : mode === 'register' &&
                  invitationToken &&
                  registrationAvailability === 'available' ? (
                  <>
                    <div className="login-intro">
                      <p className="eyebrow eyebrow-inverse">
                        {t('invitationEntry.eyebrow')}
                      </p>
                      <h2
                        id="identity-entry-heading"
                        className="invite-hero-title"
                      >
                        {t('invitationEntry.title', { name: inviterName })}
                      </h2>
                      <p className="muted invite-hero-body">
                        {t('invitationEntry.body')}
                      </p>
                    </div>
                    <form
                      onSubmit={submitRegistration}
                      className="form-grid login-form"
                    >
                      <div className="field-group">
                        <label htmlFor="display-name">
                          {t('identity.displayName')}
                        </label>
                        <input
                          id="display-name"
                          name="displayName"
                          autoComplete="name"
                          required
                        />
                      </div>
                      <EmailField />
                      <PasswordFields />
                      <button
                        type="submit"
                        disabled={pendingAction === 'register'}
                        aria-busy={pendingAction === 'register'}
                      >
                        {pendingAction === 'register'
                          ? t('identity.registerPending')
                          : t('identity.registerSubmit')}
                      </button>
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => switchMode('signIn')}
                      >
                        {t('identity.haveAccount')}
                      </button>
                    </form>
                  </>
                ) : mode === 'recoveryRequest' ? (
                  <>
                    <div>
                      <p className="eyebrow">
                        {t('identity.recoveryRequestEyebrow')}
                      </p>
                      <h2 id="identity-entry-heading">
                        {t('identity.recoveryRequestTitle')}
                      </h2>
                      <p className="muted">
                        {t('identity.recoveryRequestBody')}
                      </p>
                    </div>
                    {recoveryRequested ? (
                      <>
                        <NeutralMailResult statusRef={neutralMailStatusRef} />
                        <MailRequestedActions
                          pending={pendingAction === 'recoveryRequest'}
                          pendingLabel={t('identity.recoveryRequestPending')}
                          onResend={() =>
                            sendRecoveryRequest(requestedEmail.current)
                          }
                          onOtherAddress={restartMailRequest}
                        />
                      </>
                    ) : (
                      <form
                        onSubmit={submitRecoveryRequest}
                        className="form-grid login-form"
                      >
                        <EmailField />
                        <button
                          type="submit"
                          disabled={pendingAction === 'recoveryRequest'}
                          aria-busy={pendingAction === 'recoveryRequest'}
                        >
                          {pendingAction === 'recoveryRequest'
                            ? t('identity.recoveryRequestPending')
                            : t('identity.recoveryRequestSubmit')}
                        </button>
                      </form>
                    )}
                    <BackToSignIn
                      onClick={() => {
                        setRecoveryRequested(false);
                        switchMode('signIn');
                      }}
                    />
                  </>
                ) : mode === 'magicLinkRequest' ? (
                  <>
                    <div
                      className={
                        selfServiceSignupAvailable && !invitationToken
                          ? 'entry-heading entry-heading-quiet'
                          : 'entry-heading'
                      }
                    >
                      <p className="eyebrow">
                        {t(
                          invitationToken
                            ? 'invitationEntry.eyebrow'
                            : 'identity.magicLinkEyebrow',
                        )}
                      </p>
                      <h2 id="identity-entry-heading">
                        {invitationToken
                          ? t('invitationEntry.title', { name: inviterName })
                          : t('identity.magicLinkTitle')}
                      </h2>
                      <p className="muted">
                        {t(
                          invitationToken
                            ? 'invitationEntry.signInBody'
                            : 'identity.magicLinkBody',
                        )}
                      </p>
                    </div>
                    {invitationToken &&
                    registrationAvailability !== 'available' &&
                    registrationAvailability !== 'checking' ? (
                      <div className="inline-message" role="status">
                        <strong>
                          {t(
                            registrationAvailabilityTitleKey(
                              registrationAvailability,
                            ),
                          )}
                        </strong>
                        <span>
                          {t(
                            registrationAvailabilityBodyKey(
                              registrationAvailability,
                            ),
                          )}
                        </span>
                      </div>
                    ) : null}
                    {magicLinkRequested ? (
                      <>
                        <NeutralMailResult statusRef={neutralMailStatusRef} />
                        <MailRequestedActions
                          pending={pendingAction === 'magicLinkRequest'}
                          pendingLabel={t('identity.magicLinkRequestPending')}
                          onResend={() =>
                            sendMagicLinkRequest(requestedEmail.current)
                          }
                          onOtherAddress={restartMailRequest}
                        />
                      </>
                    ) : (
                      <form
                        onSubmit={submitMagicLinkRequest}
                        className="form-grid login-form"
                      >
                        {providerChoices({
                          signup: false,
                          needsTerms: false,
                          dividerKey: 'identity.dividerEmailLink',
                          passkey: true,
                        })}
                        <EmailField inputRef={emailInputRef} />
                        <button
                          type="submit"
                          disabled={pendingAction === 'magicLinkRequest'}
                          aria-busy={pendingAction === 'magicLinkRequest'}
                        >
                          {pendingAction === 'magicLinkRequest'
                            ? t('identity.magicLinkRequestPending')
                            : t('identity.magicLinkRequestSubmit')}
                        </button>
                        <p className="login-hint login-hint-compact">
                          {t('identity.magicLinkHint')}
                        </p>
                      </form>
                    )}
                    {invitationToken && selfServiceSignupAvailable ? (
                      <button
                        type="button"
                        className="tertiary"
                        onClick={() => switchMode('invitationJoin')}
                      >
                        {t('invitationEntry.newHere')}
                      </button>
                    ) : null}
                    {localPasswordEnabled ? (
                      <BackToSignIn
                        onClick={() => {
                          setMagicLinkRequested(false);
                          switchMode('signIn');
                        }}
                      />
                    ) : null}
                  </>
                ) : (
                  <>
                    <div>
                      <p className="eyebrow">
                        {invitationToken
                          ? t('invitationEntry.eyebrow')
                          : t('login.eyebrow')}
                      </p>
                      <h2 id="identity-entry-heading">
                        {invitationToken
                          ? t('invitationEntry.title', { name: inviterName })
                          : t('login.heading')}
                      </h2>
                      <p className="muted">
                        {invitationToken
                          ? t('invitationEntry.signInBody')
                          : t('login.body')}
                      </p>
                    </div>
                    {invitationToken &&
                    registrationAvailability !== 'available' ? (
                      <div className="inline-message" role="status">
                        <strong>
                          {t(
                            registrationAvailabilityTitleKey(
                              registrationAvailability,
                            ),
                          )}
                        </strong>
                        <span>
                          {t(
                            registrationAvailabilityBodyKey(
                              registrationAvailability,
                            ),
                          )}
                        </span>
                      </div>
                    ) : null}
                    <form
                      onSubmit={submitSignIn}
                      className="form-grid login-form"
                    >
                      {providerChoices({
                        signup: false,
                        needsTerms: false,
                        dividerKey: 'identity.dividerOr',
                        passkey: true,
                      })}
                      <EmailField inputRef={emailInputRef} />
                      <div className="field-group">
                        <label htmlFor="password">{t('login.password')}</label>
                        <input
                          id="password"
                          name="password"
                          type="password"
                          autoComplete="current-password"
                          required
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={pendingAction === 'signIn'}
                        aria-busy={pendingAction === 'signIn'}
                      >
                        {pendingAction === 'signIn'
                          ? t('login.pending')
                          : t('login.submit')}
                      </button>
                      {invitationToken ? (
                        registrationAvailability === 'available' &&
                        localPasswordEnabled ? (
                          <button
                            type="button"
                            className="secondary"
                            onClick={() => switchMode('register')}
                          >
                            {t('identity.createAccount')}
                          </button>
                        ) : null
                      ) : magicLinkEnabled ? (
                        <button
                          type="button"
                          className="secondary"
                          onClick={() => switchMode('magicLinkRequest')}
                        >
                          {t('identity.useMagicLink')}
                        </button>
                      ) : null}
                      {localPasswordEnabled ? (
                        <button
                          type="button"
                          className="tertiary"
                          onClick={() => switchMode('recoveryRequest')}
                        >
                          {t('identity.forgotPassword')}
                        </button>
                      ) : null}
                    </form>
                  </>
                )}
              </>
            )}

            {validationError ? (
              <p className="status status-error" role="alert">
                {validationError}
              </p>
            ) : null}
            {activeError &&
            !(activeError instanceof ActiveAccountMismatchError) &&
            entryToken?.kind !== 'magicLink' &&
            entryToken?.kind !== 'oidc' &&
            entryToken?.kind !== 'emailVerification' &&
            entryToken?.kind !== 'signup' ? (
              problemCode(activeError) === TERMS_VERSION_OUTDATED ? (
                outdatedTerms
              ) : failedAction === 'signIn' &&
                clientProblemKind(activeError) === 'unauthorized' ? (
                // A wrong password is not an expired session.
                <div
                  className="inline-message inline-message-error"
                  role="alert"
                >
                  <span>{t('login.errorFallback')}</span>
                </div>
              ) : failedAction === 'join' &&
                ['INVITATION_INVALID', 'SPACE_FULL'].includes(
                  problemCode(activeError) ?? '',
                ) ? (
                <div
                  className="inline-message inline-message-error"
                  role="alert"
                >
                  <strong>{t('invitationEntry.invalidTitle')}</strong>
                  <span>
                    {t(
                      joinUncertain
                        ? 'invitationEntry.maybeJoined'
                        : 'invitationEntry.invalidBody',
                    )}
                  </span>
                </div>
              ) : (
                <ProblemState error={activeError} />
              )
            ) : null}
            {onInvitation &&
            !entryToken &&
            mode !== 'invitationCode' &&
            mode !== 'recoveryRequest' ? (
              <button
                type="button"
                className="tertiary"
                onClick={() => switchMode('invitationCode')}
              >
                {t('invitationEntry.haveCode')}
              </button>
            ) : null}
            {demoUrl && !entryToken && !isDemoModeConfigured() ? (
              <a
                className="login-demo-link"
                href={demoUrl}
                onClick={(event) => {
                  // The native shell must not navigate away from the app.
                  if (!isCapacitorNative()) return;
                  event.preventDefault();
                  void Browser.open({ url: demoUrl });
                }}
              >
                {t('demo.launch')}
              </a>
            ) : null}
            <p className="login-assurance">{t('login.assurance')}</p>
            {cloudLegalDocumentsApply(termsOfUseVersion) ? (
              <LegalFooterLinks className="login-legal" inPlace />
            ) : null}
          </section>
        )}
      </div>
    </main>
  );
}

function InvitationFailed({
  error,
  onRetry,
  onCode,
  onClose,
}: {
  error: unknown;
  onRetry: () => void;
  onCode?: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  // Offline or a server problem says nothing about the invitation; keep it.
  if (!(error instanceof ClientProblemError) || error.status !== 422)
    return (
      <>
        <ProblemState error={error} onRetry={onRetry} />
        <button type="button" className="secondary" onClick={onClose}>
          {t('invitationEntry.notNow')}
        </button>
      </>
    );
  return (
    <>
      <UiState
        kind="error"
        title={t('invitationEntry.invalidTitle')}
        body={t('invitationEntry.invalidBody')}
      />
      <div className="form-grid">
        {onCode ? (
          <button type="button" onClick={onCode}>
            {t('invitationEntry.enterCode')}
          </button>
        ) : null}
        <button type="button" className="secondary" onClick={onClose}>
          {t('invitationEntry.back')}
        </button>
      </div>
    </>
  );
}

function NameField() {
  const { t } = useTranslation();
  const { error, errorId, fieldProps } = useInlineFieldError({
    missing: t('invitationEntry.nameMissing'),
  });
  return (
    <div className="field-group">
      <label htmlFor="display-name">{t('invitationEntry.name')}</label>
      <input
        id="display-name"
        name="displayName"
        autoComplete="name"
        required
        {...fieldProps}
      />
      {error ? (
        <p id={errorId} className="field-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function oidcFailureKeys(code: string | null): {
  title:
    | 'identity.oidcNoAccountTitle'
    | 'identity.oidcAddressTakenTitle'
    | 'identity.oidcEmailUnverifiedTitle'
    | 'identity.oidcExpiredTitle'
    | 'identity.oidcFailedTitle';
  body:
    | 'identity.oidcNoAccountBody'
    | 'identity.oidcAddressTakenBody'
    | 'identity.oidcEmailUnverifiedBody'
    | 'identity.oidcExpiredBody'
    | 'identity.oidcFailedBody';
} {
  switch (code) {
    case 'OIDC_NO_ACCOUNT':
    // Signed in with an invitation, but there is no Account to sign into.
    case TERMS_ACCEPTANCE_REQUIRED:
      return {
        title: 'identity.oidcNoAccountTitle',
        body: 'identity.oidcNoAccountBody',
      };
    case 'OIDC_ADDRESS_ALREADY_REGISTERED':
      return {
        title: 'identity.oidcAddressTakenTitle',
        body: 'identity.oidcAddressTakenBody',
      };
    case 'OIDC_EMAIL_NOT_VERIFIED':
      return {
        title: 'identity.oidcEmailUnverifiedTitle',
        body: 'identity.oidcEmailUnverifiedBody',
      };
    case 'OIDC_STATE_INVALID':
      return {
        title: 'identity.oidcExpiredTitle',
        body: 'identity.oidcExpiredBody',
      };
    default:
      return {
        title: 'identity.oidcFailedTitle',
        body: 'identity.oidcFailedBody',
      };
  }
}

function registrationAvailabilityTitleKey(
  state: RegistrationNoticeState,
):
  | 'identity.registrationCheckingTitle'
  | 'identity.registrationDisabledTitle'
  | 'identity.maintenanceTitle'
  | 'identity.registrationStatusUnavailableTitle' {
  switch (state) {
    case 'checking':
      return 'identity.registrationCheckingTitle';
    case 'administrator':
      return 'identity.registrationDisabledTitle';
    case 'maintenance':
      return 'identity.maintenanceTitle';
    case 'unreachable':
      return 'identity.registrationStatusUnavailableTitle';
  }
}

function registrationAvailabilityBodyKey(
  state: RegistrationNoticeState,
):
  | 'identity.registrationCheckingBody'
  | 'identity.registrationDisabledBody'
  | 'identity.maintenanceBody'
  | 'identity.registrationStatusUnavailableBody' {
  switch (state) {
    case 'checking':
      return 'identity.registrationCheckingBody';
    case 'administrator':
      return 'identity.registrationDisabledBody';
    case 'maintenance':
      return 'identity.maintenanceBody';
    case 'unreachable':
      return 'identity.registrationStatusUnavailableBody';
  }
}

function EmailField({
  inputRef,
}: {
  inputRef?: React.Ref<HTMLInputElement>;
} = {}) {
  const { t } = useTranslation();
  const { error, errorId, fieldProps } = useInlineFieldError({
    missing: t('login.emailMissing'),
    mismatch: t('login.emailInvalid'),
  });
  return (
    <div className="field-group">
      <label htmlFor="email">{t('login.email')}</label>
      <input
        ref={inputRef}
        id="email"
        name="email"
        type="email"
        autoComplete="username"
        autoCapitalize="none"
        spellCheck={false}
        required
        {...fieldProps}
      />
      {error ? (
        <p id={errorId} className="field-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function PasswordFields() {
  const { t } = useTranslation();
  return (
    <>
      <div className="field-group">
        <label htmlFor="new-password">{t('identity.newPassword')}</label>
        <input
          id="new-password"
          name="password"
          type="password"
          autoComplete="new-password"
          required
        />
      </div>
      <div className="field-group">
        <label htmlFor="password-confirmation">
          {t('identity.passwordConfirmation')}
        </label>
        <input
          id="password-confirmation"
          name="passwordConfirmation"
          type="password"
          autoComplete="new-password"
          required
        />
      </div>
    </>
  );
}

function NeutralMailResult({
  statusRef,
}: {
  statusRef?: React.Ref<HTMLDivElement>;
} = {}) {
  const { t } = useTranslation();
  return (
    <div
      ref={statusRef}
      tabIndex={-1}
      className="inline-message inline-message-success"
      role="status"
    >
      <strong>{t('identity.mailRequestedTitle')}</strong>
      <span>{t('identity.mailRequestedBody')}</span>
    </div>
  );
}

function MailRequestedActions({
  pending,
  pendingLabel,
  onResend,
  onOtherAddress,
}: {
  pending: boolean;
  pendingLabel: string;
  onResend: () => void;
  onOtherAddress: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="form-grid">
      <button
        type="button"
        className="secondary"
        disabled={pending}
        aria-busy={pending}
        onClick={onResend}
      >
        {pending ? pendingLabel : t('identity.requestNewLink')}
      </button>
      <button
        type="button"
        className="tertiary"
        disabled={pending}
        onClick={onOtherAddress}
      >
        {t('identity.useOtherAddress')}
      </button>
    </div>
  );
}

function BackToSignIn({ onClick }: { onClick: () => void }) {
  const { t } = useTranslation();
  return (
    <button type="button" className="secondary" onClick={onClick}>
      {t('identity.backToSignIn')}
    </button>
  );
}
