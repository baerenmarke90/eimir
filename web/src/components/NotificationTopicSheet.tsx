import { type ReactNode, type RefObject, useId, useState } from 'react';
import { NotificationChannel } from '../api/generated/models/NotificationChannel';
import type { NotificationChannelCapability } from '../api/generated/models/NotificationChannelCapability';
import { NotificationKind } from '../api/generated/models/NotificationKind';
import type { NotificationPreferenceEntry } from '../api/generated/models/NotificationPreferenceEntry';
import {
  type ChannelCapabilities,
  type ChannelState,
  channelStates,
  type NotificationChoice,
} from '../client/notificationChoices';
import type { NotificationTopicKey } from '../client/notificationTopics';
import { usePartnerText } from '../client/partnerNickname';
import { resolvedLocale, useTranslation } from '../i18n';
import { EimirIcon } from './EimirIcon';
import { PreferenceSwitch } from './PreferenceSwitch';
import { ShortTaskSheet } from './ShortTaskSheet';

const KIND_KEYS: Partial<Record<NotificationKind, string>> = {
  [NotificationKind.COMMENT_CREATED]: 'comment',
  [NotificationKind.REMINDER_DUE]: 'reminder',
  [NotificationKind.REMINDER_CREATED]: 'reminderCreated',
  [NotificationKind.THINKING_OF_YOU]: 'thinking',
  [NotificationKind.COUPLE_EXPERIENCE_SHARED]: 'experience',
  [NotificationKind.COLLECTION_SENT]: 'collectionSent',
  [NotificationKind.GARDEN_SEED_ARRIVED]: 'gardenSeed',
  [NotificationKind.RECAP_READY]: 'recapReady',
  [NotificationKind.PARTNER_KISS]: 'kiss',
  [NotificationKind.PARTNER_CHECK_IN]: 'checkIn',
};

const CHANNEL_KEYS = {
  [NotificationChannel.IN_APP]: 'inApp',
  [NotificationChannel.PUSH]: 'push',
  [NotificationChannel.EMAIL]: 'email',
} as const;

type Translate = ReturnType<typeof useTranslation>['t'];

const pushNotSetUp = (capability?: NotificationChannelCapability) =>
  capability?.reason === 'PUSH_ENDPOINT_MISSING';

/** Why a channel does not deliver at present. */
function waitingReason(
  channel: NotificationChannel,
  capability: NotificationChannelCapability | undefined,
  t: Translate,
): string {
  if (channel === NotificationChannel.PUSH)
    return t(
      pushNotSetUp(capability)
        ? 'notificationSettings.startsWhenSetUp'
        : 'notificationSettings.pushUnavailable',
    );
  if (channel === NotificationChannel.EMAIL)
    return t(
      capability?.reason === 'EMAIL_VERIFIED_PRIMARY_MISSING'
        ? 'notificationSettings.noAddress'
        : 'notificationSettings.transportUnavailable',
    );
  return t('notificationSettings.unavailable');
}

/** The channels in words, and what a chosen one still waits for. */
export function channelSummary(
  channels: readonly ChannelState[],
  capabilities: ChannelCapabilities,
  t: Translate,
): string {
  const chosen = channels.filter(({ state }) => state === 'on');
  const text = channels.some(({ state }) => state === 'mixed')
    ? t('notificationSettings.mixed')
    : chosen.length === 0
      ? t('notificationSettings.off')
      : new Intl.ListFormat(resolvedLocale(), { type: 'conjunction' }).format(
          chosen.map(({ channel }) =>
            t(`notificationSettings.${CHANNEL_KEYS[channel]}`),
          ),
        );
  const waiting = channels
    .filter(({ waiting }) => waiting)
    .map(({ channel }) =>
      t(
        channel === NotificationChannel.PUSH
          ? pushNotSetUp(capabilities.get(channel))
            ? 'notificationSettings.pushNotSetUp'
            : 'notificationSettings.pushNotPossible'
          : channel === NotificationChannel.EMAIL
            ? 'notificationSettings.emailNotPossible'
            : 'notificationSettings.unavailable',
      ),
    );
  return waiting.length ? `${text} (${waiting.join(', ')})` : text;
}

function Channel({
  name,
  own,
  hint,
  saving,
  onSave,
}: {
  /** The topic or the kind the channel belongs to. */
  name: string;
  own: ChannelState;
  hint?: string;
  saving: boolean;
  onSave: (choices: NotificationChoice[]) => void;
}) {
  const { t } = useTranslation();
  const label = t(`notificationSettings.${CHANNEL_KEYS[own.channel]}`);
  const mixed = own.state === 'mixed';
  return (
    <PreferenceSwitch
      className={mixed ? 'is-mixed' : undefined}
      label={label}
      accessibleLabel={`${name}: ${label}`}
      description={
        [mixed && t('notificationSettings.mixed'), hint]
          .filter(Boolean)
          .join('. ') || undefined
      }
      checked={own.state === 'on'}
      disabled={saving || own.changes.length === 0}
      onCheckedChange={() => onSave(own.changes)}
    />
  );
}

/** One kind on its own: its state, and on a tap its channels. */
function Kind({
  item,
  capabilities,
  saving,
  onSave,
}: {
  item: NotificationPreferenceEntry;
  capabilities: ChannelCapabilities;
  saving: boolean;
  onSave: (choices: NotificationChoice[]) => void;
}) {
  const { t } = useTranslation();
  const partnerText = usePartnerText();
  const [open, setOpen] = useState(false);
  const channelsId = useId();
  const channels = channelStates([item], capabilities);
  const name = t(`notificationSettings.${KIND_KEYS[item.kind]}`);
  const comment = item.kind === NotificationKind.COMMENT_CREATED;

  function hint(channel: NotificationChannel): string | undefined {
    if (comment && channel === NotificationChannel.PUSH)
      return partnerText('notificationSettings.commentPushDescription');
    if (comment && channel === NotificationChannel.EMAIL)
      return t('notificationSettings.commentEmailDescription');
    return item.channels.some(
      (choice) => choice.channel === channel && !choice.configurable,
    ) && item.deliveryClass !== 'IMMEDIATE'
      ? t('notificationSettings.policyUnavailable')
      : undefined;
  }

  return (
    <li>
      <button
        type="button"
        className="notification-setting-row"
        aria-expanded={open}
        aria-controls={channelsId}
        onClick={() => setOpen(!open)}
      >
        <span className="notification-setting-copy">
          <strong>{name}</strong>
          <span>
            {channelSummary(
              channels.map((own) => ({ ...own, waiting: false })),
              capabilities,
              t,
            )}
          </span>
        </span>
        <EimirIcon name="chevron-right" />
      </button>
      <div
        id={channelsId}
        className="notification-kind-channels"
        hidden={!open}
      >
        {open ? (
          <>
            {comment ? (
              <p>{t('notificationSettings.commentDescription')}</p>
            ) : null}
            {channels.map((own) => (
              <Channel
                key={own.channel}
                name={name}
                own={own}
                hint={hint(own.channel)}
                saving={saving}
                onSave={onSave}
              />
            ))}
          </>
        ) : null}
      </div>
    </li>
  );
}

/** A topic: its channels as a whole, then every kind on its own. */
export function NotificationTopicSheet({
  topic,
  items,
  open,
  capabilities,
  saving,
  feedback,
  restoreFocusRef,
  panelRef,
  onSave,
  onClose,
}: {
  topic: NotificationTopicKey;
  items: readonly NotificationPreferenceEntry[];
  open: boolean;
  capabilities: ChannelCapabilities;
  saving: boolean;
  feedback: ReactNode;
  restoreFocusRef: RefObject<HTMLElement | null>;
  panelRef: RefObject<HTMLDivElement | null>;
  onSave: (choices: NotificationChoice[]) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const name = t(`notificationSettings.${topic}`);
  const channels = channelStates(items, capabilities);
  // A single kind is the topic, unless it has something of its own to say.
  const individual =
    items.length > 1 || items[0]?.kind === NotificationKind.COMMENT_CREATED;
  return (
    <ShortTaskSheet
      open={open}
      title={name}
      restoreFocusRef={restoreFocusRef}
      onClose={onClose}
    >
      <div ref={panelRef} className="notification-topic" tabIndex={-1}>
        <p>{t(`notificationSettings.${topic}Description`)}</p>
        <div className="notification-topic-channels">
          {channels.map((own) => {
            const capability = capabilities.get(own.channel);
            return (
              <Channel
                key={own.channel}
                name={name}
                own={own}
                hint={
                  !capability?.available
                    ? waitingReason(own.channel, capability, t)
                    : own.channel === NotificationChannel.EMAIL &&
                        capability.destination
                      ? t('notificationSettings.destination', {
                          email: capability.destination,
                        })
                      : undefined
                }
                saving={saving}
                onSave={onSave}
              />
            );
          })}
        </div>
        {feedback}
        {individual ? (
          <>
            <h3>{t('notificationSettings.individual')}</h3>
            <ul className="notification-kinds">
              {items.map((item) => (
                <Kind
                  key={item.kind}
                  item={item}
                  capabilities={capabilities}
                  saving={saving}
                  onSave={onSave}
                />
              ))}
            </ul>
          </>
        ) : null}
      </div>
    </ShortTaskSheet>
  );
}
