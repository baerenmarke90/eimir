# M3 Wish/Plan Lifecycle – Binding Decisions

**Status:** `DECIDED` – effective with merge of this decision PR  
**Date:** August 26, 2026; M3-D03 and M3-D05 changed November 30, 2026  
**Tracking:** #162  
**Covers:** M3-D01, M3-D02, M3-D03, M3-D04, M3-D05, M3-D30

This document closes the blocking M3 decisions for Wish and Plan. It contains only Domain, API, persistence, Concurrency, and test decisions. It does **not release M3 runtime code**; the gate rule from `docs/m3/README.md` remains in force.

## 1. Binding sources

The decisions build on the following source-bound boundaries:

- `specification/CLEAN-ROOM-MASTER-SPEC.md`
- `specification/PRODUCT-SPEC.md`
- `docs/SECURITY.md`
- `docs/m3/README.md`
- `docs/m3/DOMAIN-MODEL.md`
- `docs/m3/API-DESIGN.md`
- `docs/m3/SECURITY-TEST-MATRIX.md`

In particular, the following remain source-bound:

- Wish is `SPACE_SHARED` with `OPEN | PLANNED | COMPLETED`.
- Plan is `SPACE_SHARED` with `IDEA | PLANNED | COMPLETED`.
- `Plan.sourceWishId` is optional.
- Wish -> Plan -> Completed -> optional Chapter is intended.
- a non-completed source-bound Plan can be returned to the Wish state.
- mutable resources use version/`If-Match`; conflicts return HTTP 409.
- Cross-Tenant access remains Privacy-safe.

## 2. M3-D01 – Shared Write Ownership

### Decision

For the shared M3 Domains **Wish, Plan, Place, Chapter, and Collection**, the baseline rule is **collaborative write**:

- both active Space members may create and read shared resources and, where allowed by the respective Domain state, modify and delete them;
- `createdBy` serves Attribution/Audit and is **not** an ACL;
- `createdBy`, `spaceId`, and technical ownership fields cannot be overridden by clients;
- Domain-specific state, Delete, or Relation rules may block a concrete mutation despite active Membership;
- missing Membership, foreign Space, or foreign resource ID remains Privacy-safe according to the existing Tenant convention.

This rule does **not** change author-only rules in other Domains such as Memory. It applies only to the named collaborative M3 planning/list resources.

### Wish/Plan specifically

- both partners may change the Wish title regardless of who created the Wish;
- both partners may change Plan title, description, and Place association;
- status fields are never set through normal PATCH;
- Wish and Plan remain separate Domain objects after conversion: changing a Wish title does not automatically synchronize the Plan title, and vice versa;
- `createdBy` remains unchanged.

### API/Audit consequences

- no creator-only 403 for Wish/Plan;
- forbidden lifecycle actions are Domain conflicts (`409`), not permission errors;
- clients may display `capabilities`, but only the server decides whether a mutation is allowed;
- Audit/Event keeps Actor ID, Resource ID, timestamp, action, and result, but no Domain titles/descriptions.

## 3. Wish lifecycle – binding derivation from D02/D03/D04

Wish has exactly this state machine:

```text
OPEN
  | convert-to-plan
  v
PLANNED
  | plan complete
  v
COMPLETED

PLANNED -- return-to-wish | unlink | delete the open Plan --> OPEN
```

Binding rules:

- `OPEN -> PLANNED` only through the atomic Wish->Plan operation;
- `PLANNED -> OPEN` only through `return-to-wish`, unlinking or deleting the originating Plan (5a);
- `PLANNED -> COMPLETED` only through Completion of the originating Plan;
- `COMPLETED` is terminal for the state machine;
- there is no direct Wish Complete route;
- there is no free Wish status PATCH;
- normal title corrections remain versioned content updates and do not change status.

## 4. M3-D02 – Wish -> Plan cardinality, atomicity, and idempotency

### Decision

A Wish may have **at most one originating Plan at a time**.

Persistence:

- `Plan.sourceWishId` is nullable;
- when set, it references a Wish in the same Space;
- `sourceWishId` is unique;
- a returned Plan rests with its Wish (5a) and converting again continues it.

### Operation

```text
POST /api/v1/spaces/{spaceId}/wishes/{wishId}/plan
If-Match: "<wish-version>"
```

Request:

```text
WishToPlanRequest
- title?        # optional Plan title; default = current Wish title
- description?
- placeId?
```

Not client-settable:

```text
sourceWishId
status
createdBy
spaceId
version
plannedStart
plannedEnd
experiencedOn
```

First successful call:

```text
201 Created
WishToPlanResponse
- wish
- plan
```

The operation creates:

```text
Wish.status       = PLANNED
Plan.status       = IDEA
Plan.sourceWishId = Wish.id
```

### Idempotent retry

If the Wish is already `PLANNED` and exactly the originating Plan exists, a repeated Convert call returns the same Plan:

```text
200 OK
WishToPlanResponse
- same wish
- same plan
```

The Retry **never** creates a second Plan. A differing request does not overwrite the existing Plan; subsequent changes happen through the Plan itself.

If the Wish is already `COMPLETED`, another conversion is not a Retry and returns a Domain conflict.

### Transaction flow

In one PostgreSQL transaction:

1. verify active Membership;
2. load the Wish Space-scoped and lock it `FOR UPDATE`;
3. check for an existing originating Plan;
4. when `PLANNED` + existing Plan, return the same Plan idempotently;
5. when `OPEN`, verify `If-Match`;
6. optionally validate `placeId` as Same-Space/authorized;
7. create Plan with `sourceWishId=wish.id`, status `IDEA`, and its own version;
8. set Wish to `PLANNED` and increment its version;
9. write safe Outbox/Audit metadata;
10. commit exactly once.

Rollback at any point leaves neither a Plan nor a half-completed Wish transition.

### Race contract

Two parallel Convert requests on the same OPEN Wish deterministically result in:

- exactly one Plan in the database;
- one request creates the Plan;
- the second waits for the Wish lock and then receives the same originating Plan as an idempotent response;
- DB Unique is the final integrity boundary.

## 5. M3-D03 – Plan -> Wish return

> **Changed by the Product Owner on 2026-11-30.** Returning no longer deletes the
> Plan: it rests with its Wish. Section 5a is binding; where this section,
> section 4 or the Delete matrix says that a returned Plan is deleted, 5a wins.

### Decision

`return-to-wish` is allowed only for **non-completed originating Plans**:

- `sourceWishId != null`;
- Plan status is `IDEA` or `PLANNED`;
- source Wish is `PLANNED`.

A Direct Plan without `sourceWishId` cannot be returned to a Wish. The user must explicitly create a new Wish instead.

### Semantics

The return operation:

1. reactivates **the same original Wish** with status `OPEN`;
2. increments the Wish version;
3. deletes the non-completed Plan;
4. removes only Plan-owned Relation/Join rows;
5. never deletes Place, Chapter, or other Domain originals;
6. does **not** automatically copy Plan title, description, or Plan dates back to the Wish.

This avoids silently overwriting divergent ProtectedPayloads. Plan-specific data is discarded by the explicitly chosen return operation; the UI must explain this destructive consequence clearly before confirmation.

### Operation

```text
POST /api/v1/spaces/{spaceId}/plans/{planId}/return-to-wish
If-Match: "<plan-version>"
```

Response:

```text
200 OK
PlanReturnToWishResponse
- wish
- removedPlanId
```

Afterward the Plan is no longer readable under its ID.

## 5a. A returned Plan rests with its Wish (2026-11-30)

**Status:** `DECIDED` by the Product Owner on 2026-11-30.

**Rationale.** M3-D03 discarded the Plan because it carried little more than a
title and a date. Today it carries photos, files, comments, lists, notes and
linked Moments, and a Plan that adopted a Wish later was destroyed the same way.
Nobody who takes a step back from a date expects to lose all of that.

**State.** A resting Plan keeps its row, ID and everything attached to it.
`resting_since` is set, `source_wish_id` stays, the status is `IDEA` without a
schedule, and the former schedule moves to `former_planned_*`. Database checks
refuse every other combination. It is not a fourth `PlanStatus`: no client ever
receives it as a Plan of the couple.

**Visibility.** A resting Plan exists for no ordinary reader. Forgetting a
reader fails safely, in three layers:

1. the authorization guard includes `presence_clause()` in every query and
   checks it again after each lock;
2. a session hook adds the same condition to every ORM `SELECT`, in Core and in
   plugins, unless the statement states `WITH_RESTING`;
3. the stored state itself is undated and `IDEA`, so a reader that bypasses both
   can still not show it as planned or completed.

`tests/unit/test_plan_reader_inventory.py` lists every reader of Plans. A new
one fails the test until it was looked at; raw SQL, child tables and deliberate
reads need a written reason. Known gap of layer 2: a Plan named only in a
`WHERE` clause without being selected or joined.

**Reading it.** `GET .../wishes/{wishId}/resting-plan` returns it read-only to
both partners, and its comments, files, photos, lists, notes and story stay
readable by its ID. Every write answers like for a missing Plan. A Wish that an
open game hides hides its resting Plan. `WishDetail.hasRestingPlan` says whether
there is one.

**Edges.**

| Operation | Result |
|---|---|
| `return-to-wish` | Wish `OPEN`, Plan rests; attendance and calendar as for a cancelled Plan |
| `POST .../resting-plan/restore` | the same Plan again; `FORMER`, `NONE` or `SCHEDULE` |
| conversion or accepted date proposal | the same Plan again with the new schedule |
| `DELETE .../plans/{planId}/wish` | unlink: Plan unchanged, Wish `OPEN` (also for a Plan that came from the Wish; the system does not record which came first) |
| `DELETE .../plans/{planId}?reopenWish=true` | Plan deleted for good, Wish `OPEN` |
| `DELETE .../wishes/{wishId}/resting-plan` | resting Plan deleted for good, Wish unchanged |
| `DELETE .../wishes/{wishId}?restingPlanVersion=n` | Wish and resting Plan deleted; without the version `409 WISH_HAS_RESTING_PLAN` |
| linking another Plan | `409 WISH_HAS_RESTING_PLAN` until `restingPlan` decides: `DELETE` or `KEEP_SEPARATE` (a Plan of its own without a date and without the Wish) |
| direct completion of the Wish | the Plan keeps resting with the completed Wish; it has no day on which it was experienced and nothing is deleted silently |

**Text of a conversion.** Clients prefill the Wish's own title and description,
so only a text that differs from them counts as typed. A typed title becomes the
Plan's title. A typed description, a replaced title and the former description
are kept one below the other in the description. A supplied Place replaces the
kept one.

**Concurrency.** The lock order stays `Place -> Wish -> Plan`; two Plans of one
operation are locked in ID order. `If-Match` is the Wish version for restore,
the version of the resting Plan for its deletion. Undo is the restore with
`FORMER`, also for a past date, and fails with a conflict once either version
moved. A repeated `NONE` or `SCHEDULE` restore answers with the restored Plan.
A repeated return answers `404` like before.

**Data.** Returning ends pending and accepted date proposals of that Wish. Media
of a resting Plan counts towards the storage quota. Export, import and operator
moves carry a resting Plan; erasing an account reaches it like every Plan, and
when only the Wish is erased the partner's Plan becomes a Plan of its own. A
deleted Place is detached and a merged Place moved. The migration downgrade
turns resting Plans into Plans of their own without a date; none is deleted.
Plans that were returned before this change cannot be recovered.

**Older clients** see an ordinary open Wish, may convert it (and get the same
Plan back with `200`) and receive a conflict where they would delete or replace
a resting Plan without naming it.

## 6. M3-D04 – Plan lifecycle and date invariants

### Binding state machine

```text
IDEA -- schedule --> PLANNED
IDEA -- complete --> COMPLETED
PLANNED -- unschedule --> IDEA
PLANNED -- complete --> COMPLETED
```

Allowed:

- `IDEA -> PLANNED`
- `PLANNED -> IDEA`
- `IDEA -> COMPLETED`
- `PLANNED -> COMPLETED`

Forbidden:

- every transition from `COMPLETED` to another status;
- freely setting `status` through normal `PATCH`;
- status self-transitions as dedicated operations.

`return-to-wish` is **not a Plan status edge**, but a dedicated Domain operation under M3-D03 that lets the Plan rest and reactivates the Wish.

### Time semantics

For the runtime slice:

- `plannedStart`: `TIMESTAMPTZ`, optional;
- `plannedEnd`: `TIMESTAMPTZ`, optional;
- `experiencedOn`: `DATE`, optional outside COMPLETED, required when COMPLETED.

Invariants:

- `plannedEnd` may be set only when `plannedStart` is set;
- if both are set: `plannedEnd >= plannedStart`;
- `IDEA` has no binding schedule: `plannedStart = null`, `plannedEnd = null`;
- `PLANNED` requires `plannedStart`; `plannedEnd` remains optional;
- `COMPLETED` requires `experiencedOn`;
- `experiencedOn` may not be in the future relative to the acting Account's local calendar day;
- Completion from `PLANNED` preserves planned times as history;
- Completion from `IDEA` is allowed for spontaneous experiences and requires no planned times.

### Lifecycle operations

```text
POST /api/v1/spaces/{spaceId}/plans/{planId}/schedule
POST /api/v1/spaces/{spaceId}/plans/{planId}/unschedule
POST /api/v1/spaces/{spaceId}/plans/{planId}/complete
```

All require `If-Match`.

`schedule`:

```text
- plannedStart   # required
- plannedEnd?    # optional
```

- on `IDEA`: status becomes `PLANNED`;
- on `PLANNED`: schedule is versionedly updated, status remains `PLANNED`.

`unschedule`:

- only on `PLANNED`;
- sets status to `IDEA`;
- clears `plannedStart/plannedEnd`.

`complete`:

```text
- experiencedOn # required
```

For an originating Plan, Completion additionally transitions the original Wish from `PLANNED` to `COMPLETED` and increments its version in the same transaction. For a Direct Plan, no Wish is created or changed.

### Normal PATCH

`PATCH Plan` may not set `status`. It may modify non-lifecycle Domain fields, in particular:

- `title`
- `description`
- `placeId`

A `COMPLETED` Plan may still be versionedly edited for Domain corrections; this does **not** reopen its status. `experiencedOn` may be versionedly corrected on a completed Plan as long as the date is not in the future.

## 7. M3-D05 – Delete semantics

### Baseline rule

Delete removes only the selected aggregate and its own Join/Child rows. No operation deletes Place, Chapter, Memory, or another Domain original as a side effect.

### Wish matrix

| Wish state | Originating Plan | DELETE Wish |
|---|---|---|
| `OPEN` | no | allowed, `204` |
| `OPEN` or `COMPLETED` | resting | only with its version named (5a) |
| `OPEN` | yes | inconsistent state -> `409`, no mutation |
| `PLANNED` | yes | blocked; use active Plan or `return-to-wish` |
| `PLANNED` | no | integrity violation -> `409`, no mutation |
| `COMPLETED` | yes | blocked while originating Plan exists |
| `COMPLETED` | no | allowed, `204` |

A completed lifecycle can therefore be removed completely by first deleting the completed Plan and then explicitly deleting the remaining completed Wish. There is no hidden Wish -> Plan Cascade.

### Plan matrix

| Plan type/status | DELETE Plan |
|---|---|
| Direct Plan (`sourceWishId=null`), `IDEA` | allowed |
| Direct Plan, `PLANNED` | allowed |
| Direct Plan, `COMPLETED` | allowed |
| Source Plan, `IDEA` or `PLANNED` | only with `reopenWish`; the Wish reopens (5a) |
| Source Plan, `COMPLETED` | allowed; source Wish remains `COMPLETED` |

When deleting a Plan:

- Plan Relation/Join rows are removed;
- referenced Places/Chapters/other originals remain;
- a completed source Wish remains and may then be deleted separately.

## 8. M3-D30 – Direct Plan Create

### Decision

A Plan may exist without a Wish because `sourceWishId` is source-bound optional.

Direct Create always produces a Plan with:

```text
sourceWishId   = null
status         = IDEA
plannedStart   = null
plannedEnd     = null
experiencedOn  = null
```

Request:

```text
PlanCreateRequest
- title        # required
- description?
- placeId?
```

Not allowed in Create request:

```text
sourceWishId
status
plannedStart
plannedEnd
experiencedOn
createdBy
spaceId
version
```

A Direct Plan is scheduled only through `/schedule` or completed spontaneously through `/complete`.

## 9. API contract – binding operation form

Wish:

```text
POST   /api/v1/spaces/{spaceId}/wishes
GET    /api/v1/spaces/{spaceId}/wishes
GET    /api/v1/spaces/{spaceId}/wishes/{wishId}
PATCH  /api/v1/spaces/{spaceId}/wishes/{wishId}
DELETE /api/v1/spaces/{spaceId}/wishes/{wishId}
POST   /api/v1/spaces/{spaceId}/wishes/{wishId}/plan
```

Plan:

```text
POST   /api/v1/spaces/{spaceId}/plans
GET    /api/v1/spaces/{spaceId}/plans
GET    /api/v1/spaces/{spaceId}/plans/{planId}
PATCH  /api/v1/spaces/{spaceId}/plans/{planId}
DELETE /api/v1/spaces/{spaceId}/plans/{planId}
POST   /api/v1/spaces/{spaceId}/plans/{planId}/schedule
POST   /api/v1/spaces/{spaceId}/plans/{planId}/unschedule
POST   /api/v1/spaces/{spaceId}/plans/{planId}/complete
POST   /api/v1/spaces/{spaceId}/plans/{planId}/return-to-wish
```

Status fields are read-only in normal PATCH requests.

## 10. Stable error codes

At minimum:

```text
WISH_NOT_FOUND                    404
PLAN_NOT_FOUND                    404
PLACE_NOT_FOUND                   404
RESOURCE_VERSION_CONFLICT         409
WISH_STATUS_TRANSITION_INVALID    409
WISH_ALREADY_COMPLETED            409
WISH_HAS_ACTIVE_PLAN              409
WISH_HAS_COMPLETED_PLAN           409
WISH_HAS_RESTING_PLAN             409
WISH_PLAN_STATE_CONFLICT          409
PLAN_STATUS_TRANSITION_INVALID    409
PLAN_SOURCE_WISH_REQUIRED         409
PLAN_HAS_SOURCE_WISH              409
PLAN_SCHEDULE_START_REQUIRED      422
PLAN_DATE_RANGE_INVALID           422
PLAN_EXPERIENCED_ON_REQUIRED      422
PLAN_EXPERIENCED_ON_IN_FUTURE     422
```

Unreadable/foreign resources remain Privacy-safe 404. No separate Cross-Space error code is introduced.

## 11. DB constraints and locking

At minimum:

- FK `plans.source_wish_id -> wishes.id`;
- Same-Space enforcement for `(source_wish_id, space_id)` through a composite integrity boundary or equivalently robust DB enforcement;
- `UNIQUE(source_wish_id)`; PostgreSQL permits multiple `NULL` values for Direct Plans;
- Check: `plannedEnd IS NULL OR plannedStart IS NOT NULL`;
- Check: `plannedEnd IS NULL OR plannedEnd >= plannedStart`;
- status/date invariants also in the Domain service and, where appropriate, as DB checks.

When Wish and source Plan are affected together, the canonical lock order is:

```text
Wish -> Plan
```

A Plan service may initially resolve the Plan ID without a lock, but must then lock the source Wish and afterward lock/revalidate the Plan again in the same transaction. This order applies to Completion, Return, and source-bound Delete checks.

Concurrency principles:

- `DELETE Wish`, `DELETE Plan`, Convert, Return, Schedule, Unschedule, and Complete use `If-Match`;
- stale mutation -> `409 RESOURCE_VERSION_CONFLICT`;
- Delete vs. Convert/Complete/Return is resolved deterministically through locks + FK/Unique + revalidation;
- no race may leave a `PLANNED` Wish without an originating Plan or create a second originating Plan.

## 12. Mandatory PostgreSQL/HTTP tests

### Shared writes / Tenant

- both active partners can mutate/delete Wish/Plan according to Domain state;
- `createdBy` remains immutable;
- Wish and Plan titles may be changed independently;
- Account without Membership / ID from another Space -> no data mutation, Privacy-safe error;
- stale `If-Match` -> 409.

### Wish lifecycle

- Create -> `OPEN`;
- no free status PATCH;
- OPEN -> PLANNED only through Convert;
- PLANNED -> OPEN only through Return;
- PLANNED -> COMPLETED only through source Plan Completion;
- COMPLETED has no status return edge.

### Wish -> Plan

- OPEN Wish -> 201 + exactly one Plan + Wish PLANNED;
- Plan starts IDEA;
- identical Retry while PLANNED -> 200 with same Plan ID;
- differing Retry does not overwrite existing Plan;
- two parallel Convert requests -> exactly one Plan;
- failure between Plan insert and Wish update -> complete rollback;
- stale OPEN Wish -> 409 and no Plan;
- COMPLETED Wish -> 409;
- foreign `placeId` -> 404 and no Plan.

### Plan lifecycle

For every allowed edge, test Happy Path + stale version.

Explicit negative tests:

- `COMPLETED -> IDEA` forbidden;
- `COMPLETED -> PLANNED` forbidden;
- PLANNED without `plannedStart` forbidden;
- `plannedEnd < plannedStart` forbidden;
- future `experiencedOn` forbidden;
- Completion from IDEA allowed;
- Completion from PLANNED allowed and preserves planned times;
- Reschedule PLANNED -> PLANNED changes only schedule + version;
- Unschedule clears planned times.

### Source Wish completion

- source Plan Complete -> Plan COMPLETED + Wish COMPLETED in one commit;
- failure after either mutation -> complete rollback;
- parallel Complete/Return/Delete -> deterministic result without half lifecycle.

### Return-to-Wish

- source IDEA/PLANNED -> Wish OPEN + Plan rests (5a);
- Direct Plan -> 409;
- COMPLETED source Plan -> 409;
- Plan payload is not automatically copied back into Wish;
- Plan Join rows and original targets remain.

### Delete

Every row of the Wish/Plan Delete matrix receives an HTTP and PostgreSQL test. Additionally:

- Delete vs. Convert;
- Delete vs. Complete;
- Delete vs. Return;
- no original-resource Cascade;
- after deleting a completed source Plan, Wish remains COMPLETED and separately deletable.

## 12a. Repeating a completed Wish ("Nochmal erleben") – #1816

**Status:** `DECIDED` by the Product Owner on 2026-11-13 (chat decision recorded in #1816).

A completed Wish can be experienced again without reopening it:

- `POST /api/v1/spaces/{spaceId}/wishes/{wishId}/repeat` creates a **new** Wish with status `OPEN`. It is allowed only when the source Wish is `COMPLETED`; any other state returns `409 WISH_REPEAT_REQUIRES_COMPLETED`.
- `COMPLETED` stays terminal and `Plan.sourceWishId` stays unique (M3-D02). The source keeps its Plan, Chapter and version; nothing about it changes.
- The new Wish remembers its origin through three server-controlled fields, none of which a client can set:
  - `followedFromWishId` – nullable soft link to the source Wish of the same Space (composite foreign key, `ON DELETE SET NULL (followed_from_wish_id)`, so deleting the source never blocks or cascades);
  - `seriesId` – groups a Wish with its repeats; equals the ID of the first Wish and survives deletion of the source;
  - `seriesPosition` – 1 for the first Wish, source position + 1 for a repeat; immutable.
- Title, description and tags are an editable **proposal**: omitted fields are copied from the source, supplied fields replace them. A Wish has no Place; a Place belongs to the Plan.
- No `If-Match` is needed because a new resource is created. Idempotency uses the existing create receipt (`Idempotency-Key`): a retry returns the first created Wish with `200`, never a second one.
- Both Space members may repeat (M3-D01). Cross-Space and missing Membership stay Privacy-safe (`404 WISH_NOT_FOUND`).
- Several open repeats of the same source are allowed; the soft link is not unique.
- No new event type: creation records `WISH_CREATED` without authored content (M3-D13).

Not decided here: how reminders show the originating Wish and how the "Done" list groups a series. Both are presentation of these fields and are tracked in #1816.

## 13. Privacy/Telemetry consequences

Wish and Plan titles/descriptions do not belong in logs, Analytics, Error Context, or Domain Event payloads. Technical IDs, Actor, Space, version, Event type, and safe status values are permitted according to later-finalized M3-D23.

## 14. Consequences for M3-S1/S2

After the repository-defined M3 runtime release, Wish/Plan runtime slices may rely on this contract. Still outside this decision scope:

- Place field classification and Relation details (#163),
- Collections/Private Area (#164),
- G3/client/Export/cache boundaries (#165),
- global Search,
- Plan checklist/Attachments,
- complete Web/Android productization.
