import { NotificationChannel } from '../api/generated/models/NotificationChannel';
import type { NotificationChannelCapability } from '../api/generated/models/NotificationChannelCapability';
import { NotificationKind } from '../api/generated/models/NotificationKind';
import type { NotificationPreferenceEntry } from '../api/generated/models/NotificationPreferenceEntry';
import type { NotificationPreferencesView } from '../api/generated/models/NotificationPreferencesView';
import type { NotificationTopic } from './notificationTopics';

export const NOTIFICATION_CHANNELS = [
  NotificationChannel.IN_APP,
  NotificationChannel.PUSH,
  NotificationChannel.EMAIL,
] as const;

export type ChannelCapabilities = ReadonlyMap<
  NotificationChannel,
  NotificationChannelCapability
>;

export interface NotificationChoice {
  kind: NotificationKind;
  channel: NotificationChannel;
  enabled: boolean;
}

/** One channel of one or several kinds, as it stands and as it can change. */
export interface ChannelState {
  channel: NotificationChannel;
  state: 'on' | 'off' | 'mixed';
  /** Chosen, but nothing can arrive this way at present. */
  waiting: boolean;
  /** What a tap writes; empty when the server has fixed the choice. */
  changes: NotificationChoice[];
}

export function channelCapabilities(
  view: NotificationPreferencesView,
): ChannelCapabilities {
  return new Map(view.capabilities.map((cap) => [cap.channel, cap]));
}

export function topicItems(
  topic: NotificationTopic,
  view: NotificationPreferencesView,
): NotificationPreferenceEntry[] {
  return topic.kinds
    .map((kind) => view.items.find((item) => item.kind === kind))
    .filter((item) => item !== undefined);
}

function canConfigure(
  kind: NotificationKind,
  channel: NotificationChannel,
  choice: { configurable: boolean; enabled: boolean },
  capability?: NotificationChannelCapability,
) {
  return (
    choice.configurable &&
    (choice.enabled ||
      capability?.available === true ||
      (kind === NotificationKind.COMMENT_CREATED &&
        channel === NotificationChannel.PUSH))
  );
}

/**
 * The channels that are chosen or can be chosen. A channel that is neither does
 * not appear; a chosen one stays until it is turned off.
 */
export function channelStates(
  items: readonly NotificationPreferenceEntry[],
  capabilities: ChannelCapabilities,
): ChannelState[] {
  return NOTIFICATION_CHANNELS.flatMap((channel) => {
    const capability = capabilities.get(channel);
    // What the server does not offer for a kind is no choice that could differ.
    const offered = items.flatMap((item) =>
      item.channels
        .filter(
          (choice) =>
            choice.channel === channel &&
            (choice.enabled || choice.configurable),
        )
        .map((choice) => ({
          ...choice,
          kind: item.kind,
          editable: canConfigure(item.kind, channel, choice, capability),
        })),
    );
    if (!offered.some(({ enabled, editable }) => enabled || editable))
      return [];
    const on = offered.filter(({ enabled }) => enabled).length;
    const editable = offered.filter((choice) => choice.editable);
    // With nothing left to turn on, the remaining choices can be turned off.
    const value = editable.some(({ enabled }) => !enabled);
    return [
      {
        channel,
        state: on === 0 ? 'off' : on === offered.length ? 'on' : 'mixed',
        waiting: on > 0 && !capability?.available,
        changes: editable
          .filter(({ enabled }) => enabled !== value)
          .map(({ kind }) => ({ kind, channel, enabled: value })),
      } satisfies ChannelState,
    ];
  });
}
