# Privacy Model

## Position

eimir. manages what a couple voluntarily puts into it: memories,
emotional moments, wishes, private notes, and preferences. This is not
arbitrary application content. How it is handled is a product feature.

No advertising. No sale of personal data. No unnecessary tracking.
Sensitive content does not flow into analytics.

## Classes

| Class | Visible to | Examples |
|---|---|---|
| `SPACE_SHARED` | both partners | shared memory, milestone, plan |
| `OWNER_ONLY` | owner only | private note, gift idea, private HeartMoment |
| `TEMPORARY_SHARED` | shared for a limited time | time-limited sharing |
| `EPHEMERAL_CONTEXT` | short-lived, with TTL | derived situation, presence |
| `SYSTEM_METADATA` | system | job, audit, outbox |

There is no implicit public class. Public sharing links are not part of 1.0.

## The hard boundary

The partner is **not** a privileged reader. For `OWNER_ONLY`, the partner is
treated the same as any unrelated person.

This applies especially to private storage — private notes, gift ideas,
private lists — and to HeartMoments with `visibility = PRIVATE`. A surprise
that its recipient can see is not a surprise.

This is enforced server-side in the query, not in presentation logic.

## Shared Story editing (#1603)

The Product Owner explicitly authorized collaborative content editing on
2026-11-02. This supersedes author-only **Update** for shared Memories,
HeartMoments and Milestones in the original section 14/M2 baseline; it does not
supersede private visibility, authorship, Delete or privacy-transition authority.

The same-Space authorization rule distinguishes `EDIT` from destructive `WRITE`.
Only the three explicitly opted-in Story domains allow partner content edits.
Owner-only rows still require their owner for every access. Detail and Timeline
project the same capabilities: `canEdit` may be true for a partner while
`canDelete` is false. Existing author identity remains immutable, optimistic
concurrency rejects stale edits, and lost membership revokes access normally.

A partner may attach their own ready, unbound same-Space upload to a shared
Memory while retaining the original author's photos. They cannot borrow another
person's unbound upload or delete that person's saved photo by replacing the
attachment set. A shared HeartMoment retains its single-photo cardinality; a
partner may fill an empty slot but cannot remove/replace the author's photo.
Photo sensitivity remains protected metadata: the Story author or the photo's
owner may change it; another content editor may only retain its current value.
Editors hide unavailable classification controls while new uploads remain editable.
Visibility transitions stay author-only and separate from content updates.
Existing collaborative Plan/Wish/Place semantics and private domains are unchanged.
No schema, data ownership, entitlement or retention migration is required.

## Two kinds of profile information

They are strictly separated because confusing them causes direct harm:

**`SELF_PROFILE`** — information someone shares about themselves with their
partner. Favorite food, favorite flowers, genres, dislikes. It is visible to
the partner by design.

**`PRIVATE_PARTNER_NOTE`** — information someone records privately about their
partner. Gift idea, observation, surprise planning. It must never appear in
the visible partner profile.

Both describe the same person. Only one may be visible to that person.

## Person colour pair (2026-11-16)

Each person may choose one fixed pair of colours for their own view: their own
colour first, then their partner's. It is a personal appearance setting stored
next to the app icon and Wir design, readable only by that account through
`GET /spaces/{spaceId}/appearance/person-colours`. It is **never shared with the
partner**, carries **no statement about gender** and is not asked as a gender
question. Without a choice the clients use blue for yourself and rose for the
partner. It is part of the personal export, removed with the account and Space
membership, and never used for analytics, recommendations, copy or push content.

## Memory world (2026-11-25)

Each person may choose one memory world (#2283) for their own view of the
rediscovered memories in Momente: a presentation of the rediscovery selection
(and, for the Momentwolke, of the diary entries already loaded for that
person), stored next to the app icon and Wir design and readable only by that
account through `GET /spaces/{spaceId}/appearance/memory-world`. It is **never
shared with the partner** and never changes what is shown: a world shows only
what the rediscovery selection or the diary already shows that person, and
sensitive photos stay hidden
by default (a device-local switch, not stored on the server). Without a choice
the clients show the Story presentation. It is part of the personal export,
removed with the account and Space membership, and never used for analytics,
recommendations, copy or push content.

## Third parties

Children, family members, and friends are not accounts. `RelatedPerson`
deliberately stores little: display name, relationship, and optional birthday.

By default, **no** addresses, schools, or third-party phone numbers are stored.
Those people have never provided consent.

`birthday_year_known` allows a birthday without a year — for a child, age is
often more sensitive than the day itself.

## Location

Live location, presence and external location history are **off** by default
and require explicit opt-in. Selected-photo Place association is the scoped
default-on exception approved in #1459/#1465: an account may disable it in
Settings → Memories. It does not request live location or track a device.

Selected moment primary photos may retain readable EXIF/ICC, including GPS,
capture time and device information, under [ADR 0014](decisions/0014-moment-photo-metadata-preservation.md).
Authorized readers of the primary file can receive that metadata. Disabling
automatic Place association or removing a Place relation does not scrub the
file. Thumbnails and unrelated uploads keep their metadata removal policy;
generic API projections, logs, events and indexes do not expose retained EXIF.

Four concepts are kept strictly separate:

| Concept | Meaning |
|---|---|
| `Place` | deliberately stored shared place |
| `LocationHistory` | external history from an integration |
| `Presence` | current, short-lived location |
| `Context` | derived situation, for example "probably at the supermarket" |

Where possible, evaluation happens on the device rather than in the cloud.
Server-side location data uses the minimum required precision, short retention,
no location data in normal logs, and can be revoked at any time.

Optional partner distance remains off until deliberately enabled and does not
create a persistent history. Its runtime contract — sharing levels, recipient
binding, snapped precision, 24-hour snapshot expiry, energy rules and the
Premium boundary — is [PARTNER-LOCATION.md](m9/PARTNER-LOCATION.md) (#1792).
Sharing is approximate by default. Each person may instead choose **precise**
sharing (Product Owner, 2026-11-17): the device then rounds its position to
about 100 m before anything is sent, the Android precise-location permission is
requested only after that choice, and the choice is stored with the person's own
consent and never revealed to the partner. Precise location is never requested
in the background and never for any other feature.

One device per person leads (Product Owner, 2026-11-30). Only that device measures
and publishes. The person's other devices ask for no position or permission: the
server computes their distance from the person's **own** stored snapshot, only while
their own share is active, and returns the band but no coordinates. The lead is a
reference to the person's device session. Only the person sees it; it is never
exported, and the partner learns nothing about devices.

### Selected-photo places and readable addresses (#1459 / #1478)

The later Product Owner decision for #1459 makes selected-photo Place association
default ON under an account-wide revocable preference; it does not enable device
tracking, LocationHistory, Presence or inference. #1478 additionally permits
asynchronous reverse lookup of canonical shared photo coordinates, including
untouched historical automatic Places. Private HeartMoments never enter this path.

The backend Photon adapter sends only the saved coordinate pair and a language
code to the configured origin. By default this is `https://photon.komoot.io`; the
service sees these coordinates and the backend IP. No photograph, EXIF blob,
Memory title, account/Space identity or authorization credential is transmitted.
This is a concrete third-party data flow, not an anonymous or on-device claim.
The existing setting explains the flow; operators may replace the origin with
their own Photon instance or disable lookup with an empty value. An operator
must review its own recipient/privacy and availability obligations before a
managed launch; the public demo has no SLA.

The job holds current owner/Membership, preference, Place and shared-target
authorization against concurrent changes before egress. Manual correction,
unlink, private transitions, disabled Accounts and ended Memberships stop later
work. OFF prevents pending lookups and future extraction; it preserves previously
saved history and cannot retract a lookup already delivered to the service.
The ordinary job payload contains canonical IDs only. No cross-couple location
cache is created. Lookup results live in the existing protected Place payload,
including OSM source attribution, with the same encryption, export, backup and
deletion boundary. Provider failure retains the original coordinate/map action.

Opening an external map remains a separate deliberate action. Its destination
receives the original saved coordinates, with no account token or referrer. The
browser makes no map, geocoder, tile or preview request merely to read a Memory.

## Notifications

Push notifications contain **no** sensitive text by default.

> de-DE product copy example: **Neue Aktivität in eimir.**

instead of the original private text. A notification can appear on a locked
screen that other people may see — possibly the partner for whom a surprise is
intended.

### Device push delivery (#565)

Device push is off until the person activates it in notification settings and
grants the OS permission. That screen discloses that the delivery provider gets
an installation identifier and connection metadata. Firebase Messaging auto-init
is disabled; this integration adds no Analytics, advertising, Crashlytics or
notification-content analytics SDK. Reading availability does not create an FID.

An FCM-capable Android build uses the operator's matching Firebase project;
otherwise a configured UnifiedPush distributor can be used. An active provider
is retained until explicitly disabled, without silent dual registration.
Google receives the Firebase installation ID (FID), the random per-activation
identifier, delivery timing and technical connection/service metadata (including
the network address needed for the connection). Neither provider receives an
Account/Space identifier, name, message text, domain object, route or URL in the
wake payload. The FCM data payload is exactly `type= wake` plus `activationId`;
UnifiedPush keeps its encrypted wake payload. Private notifications are fetched
through the existing authenticated API after the wake.

The backend protects the endpoint value at rest and binds it to the authenticated
Account. Android binds callbacks and OS notification taps to Account, API origin,
provider and a random activation. Disable, sign-out or replacement invalidates
local ownership and pending OS notifications immediately, revokes the owned
backend endpoint while authenticated, and retires the FCM registration and FID.
Failed provider cleanup remains pending and blocks a new FCM activation until
it succeeds; it must not restore local delivery permission.

Provider deletion is asynchronous. Google documents FID retention until deletion
is requested, followed by removal from live and backup systems within 180 days.
This is not an immediate erasure or EU-only processing promise. Operators must
include their chosen push provider and international processing in their actual
service privacy notice. This delivery implementation does not complete the
separate public Cloud launch/privacy gate.

Sources checked 2026-10-20: [Firebase privacy information](https://firebase.google.com/support/privacy),
[installation deletion](https://firebase.google.com/docs/projects/manage-installations#delete_a_firebase_installation).

## Analytics

Allowed technical and product events include: app version, opened screen,
feature used, crash, account created, partner invited, partner joined, first
memory created, activity after 7 and 30 days, and subscription status.

Not collected: contents of memories, HeartMoments, answers, private notes and
gift ideas, or personal location descriptions.

No mandatory advertising-network SDK is included in the product.

## Portability and deletion

A versioned native transfer format allows complete export of user data.
Passwords, passkeys, refresh tokens, sessions, push tokens, and security logs
are not exported — they are access mechanisms, not memories.

Deleting a chapter, place, or list removes relationships but **does not** delete
another person's original content. Dissolving a chapter must not delete a
partner's memories.

A deleted shared note rests in a trash for 30 days, where both partners can bring it
back; it is then erased with its notices by the retention job, which runs every six
hours. Only its name and the deletion time are shown, who deleted it is not stored, and
no other surface can read it. Account and Space deletion reach the trash at once; a
portable copy still holds it, as trash with its date.

Account deletion and Space deletion are separate, explicit operations.
Concrete retention periods are defined before the cloud launch.

## Disabled features

Disabling a feature **never** deletes its data automatically. Turning a feature
off is not a deletion request.
