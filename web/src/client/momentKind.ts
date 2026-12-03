import type { AttachmentEntry } from '../api/generated/models/AttachmentEntry';
import { ContentVisibility } from '../api/generated/models/ContentVisibility';
import type { HeartEmotion } from '../api/generated/models/HeartEmotion';
import type { HeartMomentCreate } from '../api/generated/models/HeartMomentCreate';
import type { HeartMomentUpdate } from '../api/generated/models/HeartMomentUpdate';
import type { HeartMomentLocation } from '../api/generated/models/HeartMomentLocation';
import type { MemoryUpdate } from '../api/generated/models/MemoryUpdate';
import type { MilestoneCreate } from '../api/generated/models/MilestoneCreate';
import type { MilestoneUpdate } from '../api/generated/models/MilestoneUpdate';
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

export {
  MOMENT_KIND_PARAM,
  type MomentKindPreset,
  momentKindPreset,
} from './momentKindPreset';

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

/** What the shared editor changes on a saved moment, ready for its kind. */
export interface MomentEditFields {
  readonly title: string;
  readonly body: string;
  readonly tags: readonly string[];
  readonly happenedOn: Date;
  readonly happenedUntil: Date | null;
  /** Only when the places were changed; the saved order guards the write. */
  readonly places?: {
    readonly placeIds: readonly string[];
    readonly expectedPlaceIds: readonly string[];
  };
  /** Only when the people were changed; the saved links guard the write. */
  readonly people?: {
    readonly value: readonly MomentPerson[];
    readonly expectedPersonIds: readonly string[];
  };
  readonly attachments: readonly AttachmentEntry[];
  readonly selectedCoverAttachmentId: string | null;
  /** Title and speaker of the voice note; empty when there is none. */
  readonly voice: { readonly title: string; readonly speaker: string };
}

function editedFields(fields: MomentEditFields) {
  return {
    title: fields.title.trim(),
    tags: [...fields.tags],
    happenedOn: fields.happenedOn,
    happenedUntil: fields.happenedUntil,
    audioTitle: fields.voice.title.trim(),
    audioSpeakerName: fields.voice.speaker.trim(),
    ...(fields.places
      ? {
          placeIds: [...fields.places.placeIds],
          expectedPlaceIds: [...fields.places.expectedPlaceIds],
        }
      : {}),
    ...(fields.people
      ? {
          ...momentPeopleFields(fields.people.value),
          expectedPersonIds: [...fields.people.expectedPersonIds],
        }
      : {}),
  };
}

/** A Memory's media are replaced by their own request, after this one. */
export function memoryUpdateOf(fields: MomentEditFields): MemoryUpdate {
  return { ...editedFields(fields), body: fields.body };
}

/**
 * A private Heart Moment never carries shared Places or people; its place is
 * a private copy, sent only when it changed (an empty list removes it).
 */
export function heartMomentUpdateOf(
  fields: MomentEditFields,
  emotion: HeartEmotionValue,
  visibility: ContentVisibilityValue,
  privateLocation?: { readonly value: HeartMomentLocation | null },
): HeartMomentUpdate {
  const isShared = visibility === ContentVisibility.SHARED;
  return {
    ...editedFields({
      ...fields,
      places: isShared ? fields.places : undefined,
      people: isShared ? fields.people : undefined,
    }),
    text: fields.body,
    emotion,
    attachments: [...fields.attachments],
    selectedCoverAttachmentId: fields.selectedCoverAttachmentId,
    ...(!isShared && privateLocation
      ? {
          locations: privateLocation.value ? [privateLocation.value] : [],
        }
      : {}),
  };
}

export function milestoneUpdateOf(fields: MomentEditFields): MilestoneUpdate {
  return {
    ...editedFields(fields),
    body: fields.body,
    attachments: [...fields.attachments],
    selectedCoverAttachmentId: fields.selectedCoverAttachmentId,
  };
}
