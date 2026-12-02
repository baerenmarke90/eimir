import { describe, expect, it } from 'vitest';
import {
  heartMomentCreateOf,
  heartMomentUpdateOf,
  type MomentCreateFields,
  type MomentEditFields,
  memoryUpdateOf,
  milestoneCreateOf,
  milestoneUpdateOf,
  momentKindOf,
  momentKindPreset,
} from './momentKind';

const fields: MomentCreateFields = {
  title: '  Fog on the lake ',
  body: 'Early, with a thermos.',
  tags: ['Lake'],
  happenedOn: new Date('2026-12-01T00:00:00Z'),
  placeIds: ['place-1'],
  people: [{ id: 'person-1', name: 'Mara' }, { name: 'Sam' }],
  attachments: [{ attachmentId: 'photo-1', position: 0, isSensitive: false }],
  selectedCoverAttachmentId: 'photo-1',
};

describe('momentKindOf', () => {
  it('derives the kind from what was added', () => {
    expect(momentKindOf(null, false)).toBe('memory');
    expect(momentKindOf('LOVED', false)).toBe('heartMoment');
    expect(momentKindOf(null, true)).toBe('milestone');
    // The editor never sends both; a milestone wins if it ever happened.
    expect(momentKindOf('LOVED', true)).toBe('milestone');
  });
});

describe('momentKindPreset', () => {
  it('reads only the known presets', () => {
    expect(momentKindPreset(new URLSearchParams('kind=feeling'))).toBe(
      'feeling',
    );
    expect(momentKindPreset(new URLSearchParams('kind=milestone'))).toBe(
      'milestone',
    );
    expect(momentKindPreset(new URLSearchParams('kind=memory'))).toBeNull();
    expect(momentKindPreset(new URLSearchParams(''))).toBeNull();
  });
});

describe('heartMomentCreateOf', () => {
  it('shares places and people with both', () => {
    const body = heartMomentCreateOf(fields, 'SEEN', 'SHARED', null);
    expect(body).toMatchObject({
      title: 'Fog on the lake',
      text: 'Early, with a thermos.',
      emotion: 'SEEN',
      visibility: 'SHARED',
      placeIds: ['place-1'],
      personIds: ['person-1'],
      newPeople: ['Sam'],
      selectedCoverAttachmentId: 'photo-1',
    });
    expect(body.locations).toBeUndefined();
  });

  it('never carries shared Places or people when private', () => {
    const body = heartMomentCreateOf(fields, 'SEEN', 'PRIVATE', {
      name: 'Old pier',
      address: null,
      latitude: 53.5,
      longitude: 9.9,
    });
    expect(body.visibility).toBe('PRIVATE');
    expect(body.placeIds).toBeUndefined();
    expect(body.personIds).toBeUndefined();
    expect(body.newPeople).toBeUndefined();
    expect(body.locations).toEqual([
      { name: 'Old pier', address: null, latitude: 53.5, longitude: 9.9 },
    ]);
  });

  it('sends the voice note title and speaker with the voice note', () => {
    const body = heartMomentCreateOf(
      { ...fields, voice: { title: ' Lake ', speaker: ' Lea ' } },
      'LOVED',
      'SHARED',
      null,
    );
    expect(body.audioTitle).toBe('Lake');
    expect(body.audioSpeakerName).toBe('Lea');
  });
});

describe('milestoneCreateOf', () => {
  it('keeps an empty title empty', () => {
    const body = milestoneCreateOf({ ...fields, title: '   ' });
    expect(body.title).toBe('');
    expect(body).toMatchObject({
      body: 'Early, with a thermos.',
      placeIds: ['place-1'],
      personIds: ['person-1'],
      tags: ['Lake'],
    });
  });
});

const edited: MomentEditFields = {
  title: '  Fog on the lake ',
  body: 'Early, with a thermos.',
  tags: ['Lake'],
  happenedOn: new Date('2026-12-01T00:00:00Z'),
  happenedUntil: null,
  attachments: [{ attachmentId: 'photo-1', position: 0, isSensitive: false }],
  selectedCoverAttachmentId: 'photo-1',
  voice: { title: ' Waves ', speaker: ' Mara ' },
};
const changedLinks = {
  places: { placeIds: ['place-2'], expectedPlaceIds: ['place-1'] },
  people: {
    value: [{ id: 'person-1', name: 'Mara' }, { name: 'Sam' }],
    expectedPersonIds: ['person-9'],
  },
};
const lake = { name: 'Lakeside', latitude: 52.5, longitude: 13.4 };

describe('memoryUpdateOf', () => {
  it('writes the words and leaves media to their own request', () => {
    expect(memoryUpdateOf(edited)).toEqual({
      title: 'Fog on the lake',
      body: 'Early, with a thermos.',
      tags: ['Lake'],
      happenedOn: edited.happenedOn,
      happenedUntil: null,
      audioTitle: 'Waves',
      audioSpeakerName: 'Mara',
    });
  });

  it('sends Places and people only when changed, guarded by the saved links', () => {
    expect(memoryUpdateOf({ ...edited, ...changedLinks })).toMatchObject({
      placeIds: ['place-2'],
      expectedPlaceIds: ['place-1'],
      personIds: ['person-1'],
      newPeople: ['Sam'],
      expectedPersonIds: ['person-9'],
    });
  });
});

describe('heartMomentUpdateOf', () => {
  it('writes the feeling, its words and media, and shared links when shared', () => {
    const update = heartMomentUpdateOf(
      { ...edited, ...changedLinks },
      'GRATEFUL',
      'SHARED',
      { value: lake },
    );
    expect(update).toMatchObject({
      title: 'Fog on the lake',
      text: 'Early, with a thermos.',
      emotion: 'GRATEFUL',
      attachments: edited.attachments,
      selectedCoverAttachmentId: 'photo-1',
      placeIds: ['place-2'],
      personIds: ['person-1'],
      newPeople: ['Sam'],
    });
    // A shared feeling keeps its shared Places; no private copy is sent.
    expect(update).not.toHaveProperty('locations');
    expect(update).not.toHaveProperty('body');
    expect(update).not.toHaveProperty('visibility');
  });

  it('never carries shared Places or people when private', () => {
    const update = heartMomentUpdateOf(
      { ...edited, ...changedLinks },
      'LOVED',
      'PRIVATE',
    );
    for (const field of [
      'placeIds',
      'expectedPlaceIds',
      'personIds',
      'newPeople',
      'expectedPersonIds',
      'locations',
    ])
      expect(update).not.toHaveProperty(field);
  });

  it('sends a private place only when it changed; an empty list removes it', () => {
    expect(
      heartMomentUpdateOf(edited, 'LOVED', 'PRIVATE', { value: lake })
        .locations,
    ).toEqual([lake]);
    expect(
      heartMomentUpdateOf(edited, 'LOVED', 'PRIVATE', { value: null })
        .locations,
    ).toEqual([]);
  });
});

describe('milestoneUpdateOf', () => {
  it('writes title, words, tags, period and media', () => {
    const until = new Date('2026-12-03T00:00:00Z');
    expect(milestoneUpdateOf({ ...edited, happenedUntil: until })).toEqual({
      title: 'Fog on the lake',
      body: 'Early, with a thermos.',
      tags: ['Lake'],
      happenedOn: edited.happenedOn,
      happenedUntil: until,
      audioTitle: 'Waves',
      audioSpeakerName: 'Mara',
      attachments: edited.attachments,
      selectedCoverAttachmentId: 'photo-1',
    });
  });
});
