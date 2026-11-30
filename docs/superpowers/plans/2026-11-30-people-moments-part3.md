# People, Part 3: HeartMoments, Milestones and the Moment's Detail

**Goal:** Name who was there on shared HeartMoments and Milestones, see them on the moment, and add a moment from the profile.

**Architecture:** `eimir.people.moments` serves all three kinds; the kind follows from the moment. The write fields, the composer tool and the draft rules of part 2 are reused. `PUT /spaces/{spaceId}/related-persons/{personId}/moments/{kind}/{momentId}` links one existing moment.

**Spec:** `docs/superpowers/specs/2026-11-29-people-overview-design.md`

## Decisions

- A private HeartMoment never has people: a write that names someone is refused, and the composer hides the tool while the moment is private. Changing a draft to private keeps nobody in the request.
- Linking from the profile needs a moment both members can read and moves its version, so an editor that is open elsewhere notices.
- The moment shows its people as links to their profiles, resolved from the list the client already has.

## Review Focus

- Making a shared HeartMoment private while the partner links a person: no link survives.
- A HeartMoment of the partner that is private is indistinguishable from an unknown one.
- A lost response must not create a person twice on any kind.
- The profile picker never offers a private moment, and one that is linked already is not offered as new.

## Tasks

- [x] **1. Backend:** generalized links, HeartMoment and Milestone writes, profile link, races and privacy negatives.
- [x] **2. Composer and edit** for both kinds.
- [x] **3. People on the moment's detail.**
- [x] **4. Add moment from the profile**, in the item menu.
- [x] **5. Browser evidence.**
