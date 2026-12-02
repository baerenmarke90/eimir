import type { AttachmentEntry } from '../api/generated/models/AttachmentEntry';
import { ContentVisibility } from '../api/generated/models/ContentVisibility';
import type { HeartEmotion } from '../api/generated/models/HeartEmotion';
import type { HeartMomentCreate } from '../api/generated/models/HeartMomentCreate';
import type { HeartMomentLocation } from '../api/generated/models/HeartMomentLocation';
import type { MilestoneCreate } from '../api/generated/models/MilestoneCreate';
import { type MomentPerson, momentPeopleFields } from './momentPeople';

/**
 * One editor writes every moment. The saved kind follows what was added:
 * nothing = a memory, a feeling = a Heart Moment, a milestone = a Milestone.
 * A feeling and a milestone exclude each other.
 */
export type MomentKind = 'memory' | 'heartMoment' | 'milestone';

type HeartEmotionValue = (typeof HeartEmotion)[keyof typeof HeartEmotion];
type ContentVisibilityValue =
  (typeof ContentVisibility)[keyof typeof ContentVisibility];

export function momentKindOf(
  emotion: HeartEmotionValue | null,
  milestone: boolean,
): MomentKind {
  if (milestone) return 'milestone';
  return emotion ? 'heartMoment' : 'memory';
}

/** What an old route or a deep link asks the new editor to start with. */
export type MomentKindPreset = 'feeling' | 'milestone';

export const MOMENT_KIND_PARAM = 'kind';

export function momentKindPreset(
  search: URLSearchParams,
): MomentKindPreset | null {
  const value = search.get(MOMENT_KIND_PARAM);
  return value === 'feeling' || value === 'milestone' ? value : null;
}

/** The fields every kind shares, already validated by the editor. */
export interface MomentCreateFields {
  readonly title: string;
  readonly body: string;
  readonly tags: readonly string[];
  readonly happenedOn: Date;
  readonly happenedUntil?: Date;
  readonly placeIds: readonly string[];
  readonly people: readonly MomentPerson[];
  readonly attachments: readonly AttachmentEntry[];
  readonly selectedCoverAttachmentId: string | null;
  readonly voice?: { readonly title: string; readonly speaker: string };
}

function sharedFields(fields: MomentCreateFields) {
  return {
    // An empty title stays empty: lists name an untitled moment themselves.
    title: fields.title.trim(),
    tags: [...fields.tags],
    happenedOn: fields.happenedOn,
    ...(fields.happenedUntil ? { happenedUntil: fields.happenedUntil } : {}),
    attachments: [...fields.attachments],
    selectedCoverAttachmentId: fields.selectedCoverAttachmentId,
    ...(fields.voice
      ? {
          audioTitle: fields.voice.title.trim(),
          audioSpeakerName: fields.voice.speaker.trim(),
        }
      : {}),
  };
}

/**
 * A private Heart Moment never carries shared Places, people or a plan: its
 * place travels as a private location copy (name and coordinates only).
 */
export function heartMomentCreateOf(
  fields: MomentCreateFields,
  emotion: HeartEmotionValue,
  visibility: ContentVisibilityValue,
  privateLocation: HeartMomentLocation | null,
): HeartMomentCreate {
  const shared = visibility === ContentVisibility.SHARED;
  return {
    ...sharedFields(fields),
    text: fields.body,
    emotion,
    visibility,
    ...(shared
      ? {
          placeIds: [...fields.placeIds],
          ...(fields.people.length ? momentPeopleFields(fields.people) : {}),
        }
      : privateLocation
        ? { locations: [privateLocation] }
        : {}),
  };
}

export function milestoneCreateOf(fields: MomentCreateFields): MilestoneCreate {
  return {
    ...sharedFields(fields),
    body: fields.body,
    placeIds: [...fields.placeIds],
    ...(fields.people.length ? momentPeopleFields(fields.people) : {}),
  };
}
