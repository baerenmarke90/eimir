import { useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import type { AccountView } from '../api/generated/models/AccountView';
import { Configuration } from '../client/apiConfiguration';
import { ProfilesApi } from '../client/mediaApis';
import { usePartnerInvitations } from '../client/partnerInvitations';
import { usePartnerName } from '../client/partnerLocation';
import { usePartnerNickname } from '../client/partnerNickname';
import {
  relationshipStartOf,
  useRelationshipStart,
} from '../client/relationshipStart';
import { PRO_INFORMATION_ROUTE, profileTaskOf } from '../client/routes';
import { useTranslation } from '../i18n';
import { AddActionButton } from './AddAction';
import {
  ItemMenuOption,
  ItemMenuSheet,
  ItemMenuTrigger,
  leaveItemMenu,
} from './ItemActions';
import { PageHeader } from './PageHeader';
import { PartnerInvitationSheet } from './PartnerInvitationSheet';
import { ProblemState } from './ProblemState';
import { ProfileCoupleHero } from './ProfileCoupleHero';
import { ProfileIdentityPanel } from './ProfileIdentityPanel';
import { ProfilePreferencesSection } from './ProfilePageBase';
import { ProfileStoryCard } from './ProfileStoryCard';
import { RelationshipStartSheet } from './RelationshipStartSheet';
import type { ShortTaskSheetHandle } from './ShortTaskSheet';
import './ProfilePage.css';

export interface ProfilePageProps {
  apiBaseUrl: string;
  accessToken: string;
  account: AccountView;
  spaceId: string;
}

export function ProfilePage(props: ProfilePageProps) {
  const { t } = useTranslation();
  const location = useLocation();
  const [displayName, setDisplayName] = useState(props.account.displayName);
  // Names the partner (nickname, else name) instead of "your partner" (#2063).
  const partner = usePartnerName({
    apiBaseUrl: props.apiBaseUrl,
    accessToken: props.accessToken,
    accountId: props.account.id,
    spaceId: props.spaceId,
  });
  const { relationshipLabel, nicknameFor } = usePartnerNickname();
  // The profile's actions live in the shared menu at the top right; each row
  // raises a request that the section owning that action answers once.
  const [menuOpen, setMenuOpen] = useState(false);
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const menuSheet = useRef<ShortTaskSheetHandle>(null);
  const [requests, setRequests] = useState({
    edit: 0,
    preference: 0,
    nickname: 0,
  });
  const request = (kind: keyof typeof requests) =>
    leaveItemMenu(
      menuSheet,
      () =>
        setRequests((current) => ({ ...current, [kind]: current[kind] + 1 })),
      () => setMenuOpen(false),
    );
  const partnerLabel = partner.name
    ? relationshipLabel(partner.id, partner.name, '')
    : '';
  const currentAccount = useMemo(
    () => ({ ...props.account, displayName }),
    [props.account, displayName],
  );
  const currentProps = useMemo(
    () => ({ ...props, account: currentAccount }),
    [props, currentAccount],
  );

  const configuration = useMemo(
    () =>
      new Configuration({
        basePath: props.apiBaseUrl,
        headers: { Authorization: `Bearer ${props.accessToken}` },
      }),
    [props.accessToken, props.apiBaseUrl],
  );
  const profilesApi = useMemo(
    () => new ProfilesApi(configuration),
    [configuration],
  );

  const owner = {
    apiBaseUrl: props.apiBaseUrl,
    accessToken: props.accessToken,
    accountId: props.account.id,
    spaceId: props.spaceId,
  };
  const { query: startQuery } = useRelationshipStart(owner);
  const start = startQuery.data
    ? relationshipStartOf(startQuery.data)
    : undefined;
  const alone = partner.paired === false;
  const invitations = usePartnerInvitations(owner, alone);
  const openInvitations = invitations.open;
  const invited = (openInvitations?.length ?? 0) > 0;
  const invitedUntil = openInvitations
    ?.map(({ expiresAt }) => expiresAt)
    .sort((a, b) => Number(b) - Number(a))[0];
  const unread =
    partner.error ??
    (startQuery.data ? null : startQuery.error) ??
    invitations.error;
  const [task, setTask] = useState<'start' | 'invite' | null>(null);

  // Another page can ask for one task. The request leaves the address before
  // its sheet opens, so that Back and a reload do not ask again.
  const navigate = useNavigate();
  const requested = profileTaskOf(location.search);
  const handledRequest = useRef<string | null>(null);
  useEffect(() => {
    if (!requested || (requested === 'invite' && partner.paired === undefined))
      return;
    // The router commits the new address later; the request counts once.
    if (handledRequest.current === location.key) return;
    handledRequest.current = location.key;
    void navigate(
      { pathname: location.pathname, search: '' },
      { replace: true, state: location.state },
    );
    // Somebody joined meanwhile: there is nobody left to invite.
    if (requested === 'start' || partner.paired === false) setTask(requested);
  }, [requested, partner.paired, location, navigate]);

  // Nothing that was asked for once may open later or in another Space.
  useEffect(() => {
    if (!alone) setTask((current) => (current === 'invite' ? null : current));
  }, [alone]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a Space change is the trigger.
  useEffect(() => () => setTask(null), [props.spaceId]);

  // Whoever was invited may accept, and the link may expire, at any moment.
  const refetchPartner = partner.refetch;
  const refetchInvitations = invitations.refetch;
  useEffect(() => {
    if (!invited || !refetchPartner) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      refetchPartner();
      refetchInvitations();
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [invited, refetchPartner, refetchInvitations]);

  // The invitation returns focus to where it was opened from.
  const inviteFocus = useRef<HTMLElement | null>(null);
  const openInvite = () => {
    inviteFocus.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    setTask('invite');
  };
  const openTask = (next: 'start') =>
    leaveItemMenu(
      menuSheet,
      () => setTask(next),
      () => setMenuOpen(false),
    );

  if (location.hash === '#profile-premium')
    return <Navigate replace to={PRO_INFORMATION_ROUTE} />;

  return (
    <div className="page profile-page">
      <PageHeader
        title={
          partnerLabel
            ? t('profiles.titleWithPartner', { name: partnerLabel })
            : t(alone ? 'profileIdentity.title' : 'profiles.title')
        }
        titleAction={
          <ItemMenuTrigger
            triggerRef={menuTrigger}
            label={t('profiles.menu')}
            open={menuOpen}
            onOpen={() => setMenuOpen(true)}
          />
        }
      />
      <ItemMenuSheet
        open={menuOpen}
        title={t('profiles.menuTitle')}
        restoreFocusRef={menuTrigger}
        sheetRef={menuSheet}
        onClose={() => setMenuOpen(false)}
      >
        <ItemMenuOption
          icon="pen"
          title={t('profileIdentity.editProfile')}
          onClick={() => request('edit')}
        />
        <ItemMenuOption
          icon="hinzufuegen"
          title={t('profiles.addPreferenceShort')}
          onClick={() => request('preference')}
        />
        {partner.id ? (
          <ItemMenuOption
            icon="smile-plus"
            title={t(
              nicknameFor(partner.id)
                ? 'profiles.nickname.edit'
                : 'profiles.nickname.add',
            )}
            onClick={() => request('nickname')}
          />
        ) : null}
        {start ? (
          <ItemMenuOption
            icon="jahrestag"
            title={t(
              start.startedOn ? 'profiles.startEdit' : 'profiles.startAdd',
            )}
            onClick={() => openTask('start')}
          />
        ) : null}
        {alone && invited ? (
          <ItemMenuOption
            icon="close"
            danger
            title={t('partnerConnection.revoke')}
            disabled={invitations.revoke.isPending}
            onClick={() => {
              setMenuOpen(false);
              invitations.revoke.mutate();
            }}
          />
        ) : null}
      </ItemMenuSheet>

      {/* 1. Identity panel for current user */}
      <ProfileIdentityPanel
        {...currentProps}
        editRequest={requests.edit}
        onDisplayNameChanged={(nextDisplayName) => {
          setDisplayName(nextDisplayName);
        }}
        hero={
          <ProfileCoupleHero
            profilesApi={profilesApi}
            account={currentAccount}
            spaceId={props.spaceId}
            name={currentAccount.displayName}
            partner={
              partner.paired === undefined
                ? undefined
                : partner.id
                  ? {
                      id: partner.id,
                      name: partnerLabel || t('couplePresencePartnerFallback'),
                    }
                  : null
            }
            start={start}
            invitedUntil={openInvitations ? (invitedUntil ?? null) : undefined}
            onInvite={openInvite}
          />
        }
      />

      {partner.id ? (
        <ProfileStoryCard
          {...currentProps}
          profilesApi={profilesApi}
          partner={{
            id: partner.id,
            name: partnerLabel || t('couplePresencePartnerFallback'),
          }}
          start={start}
        />
      ) : null}

      {/* The one action in the page body: inviting is what a person alone is here
          for (Product Owner, 2026-11-29). Everything else stays in the menu. */}
      {alone && openInvitations ? (
        <AddActionButton
          icon="nachrichten"
          className="profile-invite"
          label={t(
            invited ? 'partnerConnection.renew' : 'partnerConnection.title',
          )}
          onClick={openInvite}
        />
      ) : null}

      {unread ? (
        <ProblemState
          error={unread}
          onRetry={() => {
            if (partner.error) partner.refetch?.();
            if (startQuery.error) void startQuery.refetch();
            if (invitations.error) invitations.refetch();
          }}
        />
      ) : null}

      {/* 2. Personal and partner profile content remains ahead of product/account messaging. */}
      <ProfilePreferencesSection
        {...currentProps}
        addPreferenceRequest={requests.preference}
        nicknameRequest={requests.nickname}
      />
      <RelationshipStartSheet
        apiBaseUrl={props.apiBaseUrl}
        accessToken={props.accessToken}
        spaceId={props.spaceId}
        open={task === 'start'}
        restoreFocusRef={menuTrigger}
        onClose={() => setTask(null)}
      />
      <PartnerInvitationSheet
        {...owner}
        open={task === 'invite' && alone}
        restoreFocusRef={inviteFocus}
        onClose={() => setTask(null)}
      />
    </div>
  );
}
