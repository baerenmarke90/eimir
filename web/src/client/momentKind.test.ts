import { describe, expect, it } from 'vitest';
import {
  heartMomentCreateOf,
  type MomentCreateFields,
  milestoneCreateOf,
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
