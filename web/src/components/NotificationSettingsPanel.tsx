import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import type { NotificationsApi } from '../api/generated/apis/NotificationsApi';
import { NotificationChannel } from '../api/generated/models/NotificationChannel';
import { NotificationKind } from '../api/generated/models/NotificationKind';
import type { NotificationPreferencesView } from '../api/generated/models/NotificationPreferencesView';
import { assertOnlineWrite } from '../client/connectivity';
import type { DevicePushController } from '../client/devicePush';
import { devicePushAction } from '../client/devicePushPresentation';
import {
  channelCapabilities,
  channelStates,
  type NotificationChoice,
  topicItems,
} from '../client/notificationChoices';
import {
  NOTIFICATION_TOPICS,
  type NotificationTopicKey,
  notificationTopicOf,
} from '../client/notificationTopics';
import { normalizeClientError } from '../client/problemDetails';
import { captureAuthorizedQuery } from '../client/queryIdentity';
import { applyRouteEntryHandoff } from '../client/routeEntryHandoff';
import { settingsCategoryPath } from '../client/routes';
import { useTranslation } from '../i18n';
import { DevicePushStatus } from './DevicePushStatus';
import { EimirIcon, type EimirIconName } from './EimirIcon';
import {
  channelSummary,
  NotificationTopicSheet,
} from './NotificationTopicSheet';
import { PreferenceSwitch } from './PreferenceSwitch';
import { ProblemState } from './ProblemState';
import { QuietHoursSheet } from './QuietHoursSettings';
import './NotificationSettingsPanel.css';

function Row({
  icon,
  title,
  text,
  rowRef,
  onOpen,
}: {
  icon: EimirIconName;
  title: string;
  text: string;
  rowRef?: (row: HTMLButtonElement | null) => void;
  onOpen: () => void;
}) {
  return (
    <button
      ref={rowRef}
      type="button"
      className="notification-setting-row"
      aria-haspopup="dialog"
      onClick={onOpen}
    >
      <EimirIcon name={icon} />
      <span className="notification-setting-copy">
        <strong>{title}</strong>
        <span>{text}</span>
      </span>
      <EimirIcon name="chevron-right" />
    </button>
  );
}

export function NotificationSettingsPanel({
  notificationsApi,
  accountId,
  devicePush,
  partnerName,
  children,
}: {
  notificationsApi: NotificationsApi;
  accountId: string;
  devicePush?: DevicePushController;
  partnerName?: string;
  /** The group of important days, between what one is told about and when. */
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const queryKey = ['notification-preferences', accountId];
  const [feedback, setFeedback] = useState<string | null>(null);
  const writeLock = useRef(false);
  const preferences = useQuery({
    queryKey,
    queryFn: ({ signal }) =>
      notificationsApi.getOwnNotificationPreferences({ signal }),
    retry: false,
    gcTime: 0,
  });
  const mutation = useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async (choices: NotificationChoice[]) => {
      const isCurrent = captureAuthorizedQuery(queryClient, queryKey);
      await queryClient.cancelQueries({ queryKey, exact: true });
      assertOnlineWrite();
      for (const choice of choices) {
        if (!isCurrent())
          throw new Error('Notification preference owner changed.');
        let updated: Awaited<
          ReturnType<NotificationsApi['updateOwnNotificationPreference']>
        >;
        try {
          updated = await notificationsApi.updateOwnNotificationPreference({
            kind: choice.kind,
            channel: choice.channel,
            notificationPreferenceUpdate: { enabled: choice.enabled },
          });
        } catch (error) {
          throw await normalizeClientError(error);
        }
        if (!isCurrent()) return;
        queryClient.setQueryData<NotificationPreferencesView>(
          queryKey,
          (current) =>
            current && {
              ...current,
              items: current.items.map((item) =>
                item.kind === updated.kind
                  ? {
                      ...item,
                      channels: item.channels.map((channel) =>
                        channel.channel === updated.channel
                          ? { ...channel, enabled: updated.enabled }
                          : channel,
                      ),
                    }
                  : item,
              ),
            },
        );
      }
      return isCurrent();
    },
    onSuccess: (isCurrent, choices) => {
      if (!isCurrent) return;
      setFeedback(t('notificationSettings.groupSaved'));
      if (
        choices.some(
          (choice) =>
            choice.kind === NotificationKind.GENTLE_PROMPT && choice.enabled,
        ) &&
        devicePush?.available &&
        devicePushAction(devicePush) === 'enable'
      )
        void devicePush.enable();
    },
    onError: () => {
      setFeedback(t('notificationSettings.groupFailed'));
      void queryClient.invalidateQueries({ queryKey, exact: true });
    },
    onSettled: () => {
      writeLock.current = false;
    },
  });
  // The saved switch is disabled while it saves and leaves once it is neither
  // chosen nor possible. Either way focus stays where the person was.
  const savedControl = useRef<HTMLElement | null>(null);
  const sheetPanel = useRef<HTMLDivElement>(null);
  function saveChoices(choices: NotificationChoice[]) {
    if (writeLock.current || !choices.length) return;
    writeLock.current = true;
    savedControl.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    setFeedback(null);
    mutation.mutate(choices);
  }
  useEffect(() => {
    if (mutation.isPending) return;
    const control = savedControl.current;
    savedControl.current = null;
    if (!control) return;
    const active = document.activeElement;
    if (active && active !== document.body && active !== control) return;
    if (control.isConnected && !control.hasAttribute('disabled'))
      control.focus({ preventScroll: true });
    else sheetPanel.current?.focus({ preventScroll: true });
  }, [mutation.isPending]);

  const [topic, setTopic] = useState<NotificationTopicKey>('sharedActivity');
  const [sheet, setSheet] = useState<'topic' | 'quietHours' | null>(null);
  const rows = useRef(new Map<string, HTMLButtonElement>());
  const restoreFocus = useRef<HTMLElement | null>(null);
  function openTopic(key: NotificationTopicKey) {
    restoreFocus.current = rows.current.get(key) ?? null;
    mutation.reset();
    setFeedback(null);
    setTopic(key);
    setSheet('topic');
  }
  const closeSheet = () => {
    setSheet(null);
    // What the sheet said about its own choices does not move to the page.
    setFeedback(null);
  };
  const rowRef = (key: string) => (row: HTMLButtonElement | null) => {
    if (row) rows.current.set(key, row);
    else rows.current.delete(key);
  };

  const data = preferences.data;
  const topics = data
    ? NOTIFICATION_TOPICS.map((own) => ({
        ...own,
        items: topicItems(own, data),
      })).filter(({ items }) => items.length > 0)
    : [];

  // Another page can ask for one topic. The request leaves the address before
  // the sheet opens, so that Back and a reload do not ask again.
  const location = useLocation();
  const navigate = useNavigate();
  const requested = new URLSearchParams(location.search).has('topic');
  const readable = !preferences.isPending;
  const asked = useRef<NotificationTopicKey | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the address decides, with the choices known by then.
  useEffect(() => {
    if (!readable) return;
    if (requested) {
      asked.current = notificationTopicOf(location.search);
      void navigate(
        { pathname: location.pathname, search: '' },
        { replace: true, state: location.state },
      );
      return;
    }
    const known = topics.find(({ key }) => key === asked.current);
    asked.current = null;
    if (known) openTopic(known.key);
  }, [requested, readable, location, navigate]);

  // The topics arrive after the page and push down the group a link asked for.
  // Once, and never after the person has moved.
  const followed = useRef(false);
  const moved = useRef(false);
  useEffect(() => {
    const move = () => {
      moved.current = true;
    };
    const intents = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const;
    for (const type of intents)
      window.addEventListener(type, move, { passive: true });
    return () => {
      for (const type of intents) window.removeEventListener(type, move);
    };
  }, []);
  useEffect(() => {
    if (!readable || followed.current) return;
    followed.current = true;
    if (location.hash && !moved.current) applyRouteEntryHandoff(location.hash);
  }, [readable, location.hash]);

  const capabilities = data ? channelCapabilities(data) : new Map();
  const email = data?.capabilities.find(
    ({ channel }) => channel === NotificationChannel.EMAIL,
  );
  const pushReady = data?.capabilities.some(
    ({ channel, available }) =>
      channel === NotificationChannel.PUSH && available,
  );
  const gentle = data?.items
    .find(({ kind }) => kind === NotificationKind.GENTLE_PROMPT)
    ?.channels.find(({ channel }) => channel === NotificationChannel.PUSH);
  const shownTopic = topics.find(({ key }) => key === topic);
  const result = (
    <>
      <p
        className="notification-settings-feedback"
        role="status"
        aria-live="polite"
      >
        {mutation.isPending ? t('notificationSettings.groupSaving') : feedback}
      </p>
      {mutation.error ? (
        <ProblemState
          error={mutation.error}
          onRetry={() => void preferences.refetch()}
        />
      ) : null}
    </>
  );

  return (
    <div className="notification-settings">
      {devicePush ? <DevicePushStatus devicePush={devicePush} /> : null}

      <section
        className="notification-setting-group"
        aria-labelledby="notification-settings-title"
      >
        <h2 id="notification-settings-title">
          {t('notificationSettings.title')}
        </h2>
        {preferences.isPending ? (
          <p role="status">{t('notificationSettings.loading')}</p>
        ) : preferences.error || !data ? (
          <ProblemState
            error={preferences.error}
            onRetry={() => void preferences.refetch()}
          />
        ) : data.items.length === 0 ? (
          <p>{t('notificationSettings.empty')}</p>
        ) : (
          <div className="notification-setting-rows">
            {topics.map(({ key, icon, items }) => (
              <Row
                key={key}
                rowRef={rowRef(key)}
                icon={icon}
                title={t(`notificationSettings.${key}`)}
                text={channelSummary(
                  channelStates(items, capabilities),
                  capabilities,
                  t,
                )}
                onOpen={() => openTopic(key)}
              />
            ))}
            {gentle ? (
              <div className="notification-setting-row">
                <EimirIcon name="sparkle" />
                <div className="notification-setting-copy">
                  <PreferenceSwitch
                    label={t('gentlePrompts.label')}
                    description={t('gentlePrompts.description')}
                    checked={gentle.enabled === true}
                    disabled={mutation.isPending}
                    onCheckedChange={(enabled) =>
                      saveChoices([
                        {
                          kind: NotificationKind.GENTLE_PROMPT,
                          channel: NotificationChannel.PUSH,
                          enabled,
                        },
                      ])
                    }
                  />
                  {gentle.enabled && !pushReady ? (
                    <span>{t('gentlePrompts.permissionHint')}</span>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>
        )}
        {sheet === 'topic' ? null : result}
      </section>

      {children}

      {data ? (
        <section
          className="notification-setting-group"
          aria-labelledby="notification-when-title"
        >
          <h2 id="notification-when-title">{t('notificationSettings.when')}</h2>
          <div className="notification-setting-rows">
            <Row
              rowRef={rowRef('quietHours')}
              icon="moon"
              title={t('notificationSettings.quietHoursTitle')}
              text={
                data.quietHours.enabled
                  ? t('notificationSettings.quietHoursActive', {
                      start: data.quietHours.start?.slice(0, 5),
                      end: data.quietHours.end?.slice(0, 5),
                    })
                  : t('notificationSettings.off')
              }
              onOpen={() => {
                restoreFocus.current = rows.current.get('quietHours') ?? null;
                setSheet('quietHours');
              }}
            />
          </div>
        </section>
      ) : null}

      <p className="notification-own">
        {partnerName
          ? t('notificationSettings.ownChoiceNamed', { name: partnerName })
          : t('notificationSettings.ownChoice')}
        {email?.available && email.destination
          ? ` ${t('notificationSettings.destination', { email: email.destination })}`
          : null}
      </p>
      {email?.reason === 'EMAIL_VERIFIED_PRIMARY_MISSING' ? (
        <p className="notification-own">
          <span>{t('notificationSettings.noAddress')}</span>{' '}
          <Link to={settingsCategoryPath('account')}>
            {t('notificationSettings.changeAddress')}
          </Link>
        </p>
      ) : null}

      {data ? (
        <>
          {shownTopic ? (
            <NotificationTopicSheet
              key={shownTopic.key}
              topic={shownTopic.key}
              items={shownTopic.items}
              open={sheet === 'topic'}
              capabilities={capabilities}
              saving={mutation.isPending}
              feedback={sheet === 'topic' ? result : null}
              restoreFocusRef={restoreFocus}
              panelRef={sheetPanel}
              onSave={saveChoices}
              onClose={closeSheet}
            />
          ) : null}
          <QuietHoursSheet
            open={sheet === 'quietHours'}
            quietHours={data.quietHours}
            notificationsApi={notificationsApi}
            restoreFocusRef={restoreFocus}
            onClose={closeSheet}
            onUpdated={(quietHours) =>
              queryClient.setQueryData<NotificationPreferencesView>(
                queryKey,
                (current) => current && { ...current, quietHours },
              )
            }
          />
        </>
      ) : null}
    </div>
  );
}
