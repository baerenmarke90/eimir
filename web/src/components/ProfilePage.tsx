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
import { postSnackbar } from '../client/snackbar';
import { useTranslation } from '../i18n';
import {
  ItemMenuOption,
  ItemMenuSheet,
  ItemMenuTrigger,
  leaveItemMenu,
} from './ItemActions';
import { PageHeader } from './PageHeader';
import { PartnerInvitationSheet } from './PartnerInvitationSheet';
import { ProfileCoupleHero } from './ProfileCoupleHero';
import { ProfileIdentityPanel } from './ProfileIdentityPanel';
import { ProfilePreferencesSection } from './ProfilePageBase';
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
  const invited = invitations.open.length > 0;
  const invitedUntil = invitations.open
    .map(({ expiresAt }) => expiresAt)
    .sort((a, b) => Number(b) - Number(a))[0];
  const [task, setTask] = useState<'start' | 'invite' | null>(null);

  // Another page can ask for one task. The request leaves the address before
  // its sheet opens, so that Back and a reload do not ask again.
  const navigate = useNavigate();
  const requested = profileTaskOf(location.search);
  useEffect(() => {
    if (!requested || (requested === 'invite' && partner.paired === undefined))
      return;
    void navigate(
      { pathname: location.pathname, search: '' },
      { replace: true, state: location.state },
    );
    // Its sheet stays closed when somebody joined meanwhile.
    setTask(requested);
  }, [requested, partner.paired, location.pathname, location.state, navigate]);

  // Whoever was invited may accept at any moment.
  const refetchPartner = partner.refetch;
  useEffect(() => {
    if (!invited || !refetchPartner) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') refetchPartner();
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [invited, refetchPartner]);

  const openTask = (next: 'start' | 'invite') =>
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
        title={t('profiles.menu')}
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
        <ItemMenuOption
          icon="jahrestag"
          title={t(
            start?.startedOn ? 'profiles.startEdit' : 'profiles.startAdd',
          )}
          onClick={() => openTask('start')}
        />
        {alone ? (
          <ItemMenuOption
            icon="nachrichten"
            title={t(
              invited ? 'partnerConnection.renew' : 'partnerConnection.title',
            )}
            onClick={() => openTask('invite')}
          />
        ) : null}
        {alone && invited ? (
          <ItemMenuOption
            icon="close"
            danger
            title={t(
              invitations.revoke.isPending
                ? 'partnerConnection.revoking'
                : 'partnerConnection.revoke',
            )}
            disabled={invitations.revoke.isPending}
            onClick={() =>
              invitations.revoke.mutate(undefined, {
                onSuccess: () => postSnackbar('partnerConnection.revoked'),
                onError: () => postSnackbar('partnerConnection.revokeFailed'),
                onSettled: () => setMenuOpen(false),
              })
            }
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
            invitedUntil={invitedUntil}
            onInvite={() => setTask('invite')}
          />
        }
      />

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
        restoreFocusRef={menuTrigger}
        onClose={() => setTask(null)}
      />
    </div>
  );
}
