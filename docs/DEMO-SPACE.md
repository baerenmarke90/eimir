# Canonical Demo & Manual Test Space

Issue: #304  
Status: development/QA and public product-demo facility; required before Go Live

The canonical demo Space turns the scenario in `docs/m2/DEMO-SCENARIO.md` into a repeatable,
fictional dataset for manual Web/Android QA, screenshots, demonstrations, privacy regression
coverage, and a permanently reachable public demo deployment.

It is not a database dump or a parallel domain implementation. Seeded product data still uses the
normal domain, media, privacy, outbox, reminder, and entitlement paths.

## Identities

The reserved demo identities are:

| Person | Reserved address |
|---|---|
| Lea Sommer | `demo-lea@eimir.invalid` |
| Alex Winter | `demo-alex@eimir.invalid` |

`.invalid` is deliberately non-deliverable. For manual development/QA creation, initial local
passwords are supplied only while the canonical accounts are first created through
`EIMIR_DEMO_LEA_PASSWORD` and `EIMIR_DEMO_ALEX_PASSWORD`; they are never committed or printed.

The dedicated public demo does not require an operator to provide or persist these seed passwords.
Its Compose bootstrap creates high-entropy ephemeral initial values in process memory when the
reserved Accounts do not exist yet. Those values are neither printed nor written to deployment
configuration and are not used for public entry.

Public visitors do **not** receive or enter passwords. A demo deployment shows a persona selection
page with:

- the Lea persona action (`demo.joinLea`); and
- the Alex persona action (`demo.joinAlex`).

The selected persona receives a rate-limited, one-time authentication proof. That proof is then
consumed through the ordinary magic-link session path. The deployment-only entry endpoint is
intentionally excluded from the product OpenAPI contract so generated Android/Web API clients do
not treat public-demo entry as a normal authentication capability.

## Environments

`EIMIR_ENVIRONMENT` has three operational meanings relevant here:

- `development`: local development and QA;
- `demo`: isolated public demo deployment;
- `production`: ordinary production deployment.

`demo` receives the same public-runtime hardening as `production`: HTTPS public URL, explicit
allowed hosts, a real cursor signing key, and no logging mail transport are required.

`EIMIR_ENVIRONMENT=demo` requires:

```env
EIMIR_DEMO_MODE=true
```

Conversely, the ordinary `production` environment rejects `EIMIR_DEMO_MODE=true`. This prevents the
main production instance from accidentally becoming the public demo.

## Manual create for development / QA

Run migrations first. For local development/QA, execute from `backend/`:

```bash
export EIMIR_DEMO_LEA_PASSWORD='choose-a-local-demo-password'
export EIMIR_DEMO_ALEX_PASSWORD='choose-a-different-local-demo-password'
uv run python -m scripts.demo_space create
```

Creation is idempotent. If the verified reserved accounts already share their canonical Space, the
command returns that Space instead of duplicating data. The command also reconciles the canonical
Space to the deterministic M7 module configuration defined in
`docs/m7/SPACE-MODULE-CONFIGURATION.md`; it does not infer or repair configuration authority for
ordinary user Spaces.

For deterministic acceptance runs:

```bash
uv run python -m scripts.demo_space create --reference-date 2026-08-24
```

Without `--reference-date`, the current local date becomes the reference date. The scenario derives
recent memories, future plans, past milestones, and mixed open/completed states from it.

### Today / Nostalgia acceptance fixtures (#1413, follow-up to #452)

The canonical Demo includes two additional fictional shared Memories alongside its existing 13
shorter-term stories. They use the ordinary Memory service and media binding, not a Demo-only
Dashboard selector:

- **Calendar-year anniversary:** the `lake-one-year-ago` fixture is dated one calendar year before the
  reference date and carries one authorized, READY lake photo. With the reference date above
  (`2026-08-24`), both Lea and Alex receive it in Today as the one-year retrospective
  (`2025-08-24`), subject to each viewer's existing personal dismissal state.
- **First-memory fallback:** the `first-evening-together` fixture is dated three calendar years
  before the reference date (`2023-08-24` in this example) and has **no photo**. On the
  Space's deterministic fallback weekday after `2026-08-24`, when no exact anniversary
  is eligible, both personas receive this oldest shared Memory as a text-only retrospective.

Calendar-year offsets deliberately do not assume 365 days. On a leap-day reference date,
the previous non-leap year's seed observes February 28; a February 29 anniversary cannot
be synthesized where the earlier calendar year has no February 29. This is not a change
to the normal Dashboard anniversary matching contract.

`ensure` remains non-destructive and does not add these two records to an already
initialized Demo Space. The next intentional canonical `reset` seeds them; normal
production Spaces and other Demo visitors' data are never backfilled.

The private partner Heart Moment and ordinary tenant-isolation rules remain unchanged;
integration tests explicitly verify they cannot displace the authorized candidate.
Locked time capsules (#446) and unrevealed scratch cards (#449) do not have canonical
resource models/seed fixtures yet and are **not** claimed as demonstrated.

The explicit `create` command intentionally remains available for development and QA. Public demo
Compose deployments use the automatic `ensure` path described below instead.

## Permanent public demo deployment

Run the demo as a **separate stack/database/media store/domain**, for example
`https://demo.eimir.example`. Never reuse the production database or media volume.

A representative demo environment is:

```env
EIMIR_ENVIRONMENT=demo
EIMIR_DEMO_MODE=true
EIMIR_DEMO_MODE_RESET_TIMER=true
EIMIR_DEMO_MODE_RESET_INTERVAL=6h

EIMIR_PUBLIC_BASE_URL=https://demo.eimir.example
EIMIR_ALLOWED_HOSTS=["demo.eimir.example","localhost","127.0.0.1"]
EIMIR_CURSOR_SIGNING_KEY=<independent-random-secret-at-least-32-characters>
EIMIR_MAIL_TRANSPORT=none
```

Normal production hardening remains mandatory. The demo should additionally be protected by the
reverse proxy's ordinary request/rate-limit controls because it is intentionally reachable without
a personal account.

### Explicit Compose bootstrap

Demo initialization is **not** part of the normal Self-Hosted startup chain. The canonical
`compose.yaml` defines a one-shot `demo-init` service in the additive `demo` profile only;
`api` and `worker` do not depend on it. Normal startup stays:

```text
postgres -> migrate -> api / worker -> web
```

For an intentional Demo deployment, deploy normally and then run the idempotent one-shot
explicitly. `self-hosted` supplies its `migrate` dependency and `demo` supplies the service:

```bash
docker compose --profile self-hosted --profile demo --env-file .env run --rm demo-init
```

`demo-init` runs `python -m scripts.demo_space ensure` from the same backend image as `api`
after `migrate` has succeeded.

- on `EIMIR_ENVIRONMENT=demo` with `EIMIR_DEMO_MODE=true`, it creates the canonical Lea/Alex Space if it
  is missing;
- creation is idempotent, so running it again or redeploying does not duplicate or replace an
  existing demo Space (it reports `already present`);
- initial Account passwords are generated ephemerally inside the process and are never printed or
  stored in `.env`/Arcane;
- on development and ordinary production deployments, `ensure` exits successfully without creating
  demo data;
- API and worker do not wait for it: until the command has completed, `POST /api/v1/demo/entry`
  answers `404 DEMO_IDENTITY_MISSING`. Concurrent `ensure` and periodic reset are serialized by the
  canonical-dataset lock, and the first reset is scheduled one interval after startup;
- do not put `demo` into `COMPOSE_PROFILES` and use `up --wait`: Compose treats an exited standalone
  one-shot as a failed wait;
- migrations themselves still never seed product data.

Manual `create` remains available for local development/QA and explicit troubleshooting.
`scripts/self_hosted_upgrade_rehearsal.py --scenario demo` exercises this lifecycle end to end.

## Demo-instance banner

When `EIMIR_DEMO_MODE=true`, the Web build renders a visible notice above the entire demo UI. It states
that the deployment is a demo and that visitor changes are temporary.

The banner uses the same deployment values as the reset worker:

```env
EIMIR_DEMO_MODE_RESET_TIMER=true
EIMIR_DEMO_MODE_RESET_INTERVAL=6h
```

With the example above, the UI states that the demo is reset automatically every **6 hours**. The
compact interval syntax is formatted into user-facing German text (`30m` -> `30 Minuten`, `1h` ->
`1 Stunde`, `1d` -> `1 Tag`). If the reset timer is disabled, the banner says so rather than claiming
a reset cadence that is not active.

The interval is a Web build input as well as a backend runtime setting. Changing the reset timer or
interval therefore requires rebuilding/redeploying the Web image so the displayed notice remains in
sync with the worker configuration.

## Link from the main login

The normal/main Web build can advertise the isolated demo without enabling demo mode itself:

```env
EIMIR_ENVIRONMENT=production
EIMIR_DEMO_MODE=false
EIMIR_DEMO_PUBLIC_URL=https://demo.eimir.example
```

`EIMIR_DEMO_PUBLIC_URL` is a Web build input. When present, the login card shows a quiet link
(`demo.launch`) above the assurance text and links to the separate demo
deployment. Changing the value therefore requires rebuilding the Web image.

The Android app build (`web/scripts/capacitor-build-environment.mjs`) offers the same link with the
default `https://demo.eimir.de` (override: `VITE_EIMIR_DEMO_URL`, HTTPS only). In the native shell the
link opens the system browser; the Demo bundle itself never shows it.

On the demo deployment, `EIMIR_DEMO_MODE=true` replaces the normal unauthenticated entry screen with
the Lea/Alex selection page.

## Manual reset

Reset keeps the two reserved demo Accounts and their local seed credentials, removes only the
verified canonical demo Space, and recreates its product data:

```bash
uv run python -m scripts.demo_space reset
```

A deterministic reset is also possible:

```bash
uv run python -m scripts.demo_space reset --reference-date 2026-08-24
```

The reset refuses ambiguous/partial reserved-account state, a demo Account in another active Space,
or unsafe media cleanup. It never accepts an arbitrary Space ID.

## Canonical technical identity

`display_name` is presentation state in the domain model and must never serve as durable technical
demo identity. create/ensure/reset must not depend on it to recognize a canonical demo Account:
legacy data, an operator edit, or a direct database change can leave it drifted, and that alone must
never make `demo-init` fail (#633). Public Demo visitors are separately, and already, prevented from
causing that drift themselves through the normal profile API -- see "What a visitor may change" below
(#697) -- but the technical identity does not rely on that guard either; it must hold even against
drift the guard cannot see, such as data from before this marker existed.

Each reserved persona is instead recognized by a durable technical marker, `DemoCanonicalIdentity`
(`eimir.demo.models`, table `demo_canonical_identities`): a small registry stating which
Account currently plays the `LEA` or `ALEX` persona, independent of any presentation field. Resolving
a persona for create/ensure/reset checks, in order:

1. the reserved, non-deliverable `.invalid` address belongs to the Account;
2. the durable marker for that persona, if one already exists, points at the same Account.

Owning the reserved address is a necessary check but never sufficient proof on its own to adopt a
still-missing marker -- see "Existing deployments" below for exactly when adoption is and is not
safe. If a marker already exists and points at a *different* Account than the one the reserved
address resolves to, the operation is refused; the same happens if only one of the two reserved
accounts exists, or if the reserved accounts do not share exactly one active Space. None of these
fail-closed checks are weakened by the marker: they refuse rather than guess which Account was meant,
exactly as before.

A successful reset additionally restores the canonical presentation state it owns: both personas'
display names are set back to `Lea Sommer` / `Alex Winter` regardless of what drifted them. Account
IDs never change as part of this. `ensure` (the idempotent create path Compose's `demo-init` calls)
does not itself restore the display name -- it recognizes and returns the existing Space without
touching it -- but it no longer fails because of a drifted one either; the next reset puts it back.

## What a visitor may change

Everything the reset replaces stays editable: the Space and all of its product data, and the
profile avatar, whose attachment lives in that Space and is purged with it.

Public Demo visitors are prevented from changing an Account-global reserved-persona name at all
through the normal profile API (#697), independently of anything create/ensure/reset does. In a demo
deployment (`EIMIR_ENVIRONMENT=demo` or `EIMIR_DEMO_MODE=true`), a request that would change the
Account-global display name of a reserved persona is refused with `403
DEMO_CANONICAL_IDENTITY_IMMUTABLE`. Recognition follows the reserved address rather than the current
name, so the guard still applies to an identity that has already drifted through some other path.
Setting the name to the value it already has is not a mutation and stays accepted. The Web UI hiding
a control is not part of this boundary; a visitor holds an ordinary bearer token and the refusal is
made server-side. This is not what create/ensure/reset rely on to stay working -- #633 made them
recover from a drifted name regardless -- it exists so a persona is never visibly mislabeled to other
visitors in the meantime.

Two Account-global operations were already blocked for every Account in a demo deployment and stay
that way, deliberately broader than the reserved-identity guard: self-service Account deletion
(`ACCOUNT_DELETION_DEMO_FORBIDDEN`) and Space self-offboarding
(`SPACE_OFFBOARDING_DEMO_FORBIDDEN`). All three now share one definition of "this deployment is the
demo".

The remaining Account-global surfaces are covered by the reset contract rather than by a guard.
Passkeys, linked non-local identities, one-time tokens, and device sessions are removed by the
reset itself. The local seed password cannot be reached by a public visitor at all: changing it
requires the current password, which the public demo never issues, and recovery would need a link
delivered to a deliberately non-deliverable `.invalid` address. There is no self-service endpoint
that changes an Account's email address.

## Existing deployments

A demo database created before #633 has no `demo_canonical_identities` rows yet. Adoption -- writing
the still-missing marker for a reserved-address Account -- only happens once the *existing* demo
structure already unambiguously proves that Account is the canonical persona: specifically, once the
two reserved-address Accounts are found to already share exactly one active, verified Space (the same
check `create`/`reset` always required before touching anything). Only then are any missing markers
backfilled, immediately before the operation that needed them proceeds.

Two reserved-address Accounts that exist but carry no marker *and* do not already share such a
canonical Space are **not** adopted. `create`/`ensure` refuse instead of guessing that they must be
the legitimate demo pair and building a new Space around them: owning the reserved `.invalid` address
is a necessary signal, not sufficient proof by itself, and a genuinely fresh install never carries
reserved-address Accounts without also creating their marker and Space together in the same
operation, so this state is never a false positive for one. Resolve it by hand (see "Manual reset"
and `scripts.demo_space` above), or drop the two Accounts and let the next `ensure` create them fresh.

An operator who directly edited the database into some other genuinely ambiguous state -- for
example binding the marker to an Account other than the one the reserved address resolves to --
still needs to resolve that by hand as well. Create/ensure/reset refuse to guess in that case, the
same as they always refused a partial or ambiguous reserved-account state before #633.

## Automatic reset timer

The public demo can reset itself through the existing durable PostgreSQL job queue:

```env
EIMIR_DEMO_MODE_RESET_TIMER=true
EIMIR_DEMO_MODE_RESET_INTERVAL=6h
```

Supported interval syntax is `m`, `h`, or `d`, for example `30m`, `6h`, or `1d`. Values below `5m`
or above `7d` are rejected.

The timer is independent from `EIMIR_DEMO_MODE`: demo mode may be enabled while automatic reset is
disabled. The timer itself requires demo mode.

After a successful automatic reset, public-demo authentication artifacts for Lea and Alex are
expired/removed, including device sessions, one-time authentication tokens, passkeys, and linked
non-local identities. Existing visitors therefore re-enter through the persona selection page
instead of carrying authentication state indefinitely across resets.

Automatic resets use the same complete canonical wrapper as initial creation: presentation cleanup
and stable Reminder examples are restored before the reset is considered complete.

## Seed coverage

The canonical dataset is created through normal domain services and currently includes:

- relationship start and duration settings;
- shared self-profile preferences for Lea and Alex;
- private partner notes for both owners;
- shared and owner-only RelatedPerson / ImportantDate examples;
- Memories with and without curated local stock photos, including human-authored context
  tags (for example, `Frühstück`, `Am See`, and `Kochen`);
- shared and owner-only HeartMoments with distinct authored tags;
- Milestones and Comments;
- Wishes in OPEN, PLANNED, and COMPLETED states;
- Plans in IDEA, PLANNED, and COMPLETED states, including scheduled examples;
- Places used by the canonical planning and Chapter examples, most with approximate public
  coordinates around Saarbrücken, Trier and Hamburg (river bank, park, forest lake, Porta Nigra,
  harbour) and one deliberately coordinate-free mill, so the map, the Chapter map and the
  coordinate-free path all have content;
- manual Place-to-Memory links (not invented photo GPS);
- Chapters, including Place-linked content;
- shared Collections/items, including a realistic shared checklist pinned to Today for both personas;
- recent Daily Check-in history for both personas with Vibe and Energy/Battery values and intentional gaps,
  shown with the immediate visibility that new Spaces get by default (#1790);
- a recent completed shared Plan so completion/achievement surfaces have current content;
- independent PrivateNote, GiftIdea, and PrivateCollection content for both Accounts;
- Search-visible shared/private material;
- Activity and in-app Notification projections;
- generated M4-C Reminder examples for ImportantDate, birthday, relationship anniversary, and
  planned Plan rules;
- one manual Reminder plus recipient-specific mute/rule-preference examples;
- recent-feature examples from `backend/src/eimir/demo/feature_examples.py` (see below).

### Recent-feature examples

A new canonical Space and every reset also receive examples for features that
the original scenario predates. They use ordinary domain services and are
relative to the reference date:

| Feature | Canonical content |
| --- | --- |
| Occasion marks on Moments (#1907 F2) | Both personas have a birthday (Lea's is a few weeks ahead, Alex's a few weeks back). One Memory falls on the last relationship anniversary, one on Alex's last birthday. |
| Partner distance and map connection on Wir (#1907 H1) | Both personas share distance and map indefinitely with a fictional position in two neighboring cities. A viewer's own distance still needs that viewer's device position and permission; the seed never fabricates it. The partner snapshot ages like any other and is refreshed by the next reset. |
| Shopping lists (#1808) | One shopping list with a finished earlier trip (so suggestions exist), open entries from both personas and two entries already in the cart. |
| Multi-day date-only Plans (#1895) | One Plan from a Friday two to three weeks after the reference date through the Sunday. |
| Date proposal from a Wish (#1911) | Alex proposes a Saturday-morning date for one of his open Wishes; Lea has not answered. The proposal always lies in the future, also for a past reference date. |

With the Pro plugin loaded, its `seed_demo` hook adds the Pro couple features
from `backend/pro/src/eimir_pro/demo_examples.py`. Every open example waits on
Lea, the persona most visitors pick first, while Alex is on a work trip in Trier:

| Feature | Canonical content |
| --- | --- |
| Who of us | Alex has answered every question of a round; Lea's answers are open. |
| Garden | Four weeks of history with single-partner and quiet days, replayed through the garden service without arrival notices; Alex's seed of today waits for Lea to plant it. |
| Heart hunt | Alex hid a heart in a curated living-room photo for Lea. |
| Picture ping-pong | Three turns are drawn (sun and hill, house, tree); Lea draws next. |
| Shared decision round | Two open Wishes and one date idea; Alex has published his choice. |
| Recaps | Last month's and last year's editions are requested and generated by the job runner. |

Once messages are not seeded: they are end-to-end encrypted with per-device keys,
so a server-side seed cannot create honest examples. Gestures are not seeded either.

Like the story relations, these examples are not backfilled by `ensure`.

These authored tags and Place relations are seeded only for a new canonical Space or
an intentional reset. The idempotent `ensure` operation never overwrites visitor-edited
Memories or backfills new story relations. Updating the Demo images alone therefore does
not immediately add these examples to an existing Space; the next scheduled or explicit
canonical reset does.

### November device-review and Chapter coverage (#1645)

The operator's recorded pre-update source is `52d2eeda39f11d430d01676de93ebe11c92a6567`.
The comparison through `0d0ab5f809b61059a862fa2bd97d414684d449e1` contains the delivered
#1634/#1637 device-review work and #1635/#1636 Chapter experience. Use the following
coverage map after building the updated images and intentionally resetting the Demo.
It describes fictional content in ordinary product views, not a separate Demo UI.

| Delivered area | Canonical content or deliberate acceptance boundary |
| --- | --- |
| Memory links to Plans and Wishes | The spontaneous day-trip Memory links to its completed Plan and Wish; the lake-walk Memory links to the future autumn-hike Plan and Wish; the ravioli evening links to the new-recipe idea. The movie-night Memory remains unlinked. Links never copy or complete sources. |
| Chapter reader and diary markers | The five original, overlapping dated Chapters retain their explicit Memory links. A new unhurried-evenings Chapter is undated; a new relationship-beginnings Chapter has only an end date. All seven Chapters have authored words and linked content. Only the five authored starts contribute diary markers; neither an end-only nor an undated Chapter invents a diary position/year. |
| Learned context tags | Existing shared Memory and HeartMoment labels populate ordinary suggestions immediately, including repeated lake/home themes. Lea's private surprise label remains absent for Alex. No generated proposal rows are fabricated; optional local inference uses its ordinary configured worker. |
| Own and partner comments | The lake-walk Memory has a two-person exchange, so either persona can compare their own contextual actions with the partner's comment alignment. |
| Alphabetical Places and lifecycle scopes | Four active Places (the mill, cafe, park and lake) and an archived cinema exercise distinct Active/Archived/All results. Names are fictional; new Places have no invented GPS. |
| Discover, photo layout and removed manual renewal | Existing mixed photo/text Memories, single/multi-image content and untagged examples remain. The ordinary daily authorized Discover selection and reading flow own composition and safe rotation. |
| Automatic list loading and retained browsing | The same canonical records are used by existing paginated views. Integration acceptance reads real diary and Place projections across small pages, without multiplying filler content or creating a second pagination mechanism. Device/browser acceptance still owns scrolling, offline retention and return behavior. |
| Native dates, Plan labels and HeartMoment field order | Existing scheduled Plans, complete/open Chapter periods, dated Memories and the shared/private HeartMoments populate the actual forms. Field interaction and keyboard/large-text behavior are client acceptance, not seeded state. |
| Notification onboarding and Small Invitations | Explicit real visitor/device consent remains required. The seed never enables personal prompt consent or fabricates a registered push device. |
| System time zone | The current device supplies its actual IANA zone through the normal foreground/resume path. Fictional calendar dates are not shifted to manufacture a demo. |
| Shared-experience and monthly invitation expiry | Existing fictional source history remains available. The ordinary source/period, entitlement, sharing and receipt rules decide whether an invitation exists. The seed does not invent a partner's current contribution or label an old month as the current month. |
| Video upload progress and recovery | Requires a real supported short video, the ordinary `media.video_upload` grant and an available operator processor. The seed does not bypass those boundaries, pretend an upload succeeded or enable processing infrastructure. Existing curated photos are unchanged. |

### Integration after #1643 and #1644

The dependency integration baseline is main `107c9db7ac7d9e8bf38aea54311fc9a633b51e01`,
which contains the regular merges of #1643 and #1644. Neither dependency changes
the canonical seed or its domain service signatures.

| Delivered area | Canonical content or deliberate acceptance boundary |
| --- | --- |
| Shared-experience question and full authored answer (#1643) | Visitors can author a guided experience through the normal flow, retaining its title/question and body. No guided-experience entry is pre-seeded. Current source authorization, sharing, expiry and receipt rules decide whether Today presents an incoming experience; do not fabricate a current partner contribution. |
| Secondary-page Back control and date presentation (#1643) | Existing Memory, Plan, Wish, Chapter and Place records populate the normal detail/editor routes. Browser/native acceptance owns guarded return, retained origin and date typography; no additional seed state is necessary. |
| Complete native contextual push content (#1644) | The two-person lake comment exchange provides ordinary authored comment sources. A real visitor must register their own device and consent through the normal flow before new actions can generate eligible notifications. Historical seeded comments are not replayed to manufacture previews. Public redaction, encrypted-preview version negotiation, Quiet Hours and source authorization remain normal product behavior. |

No new push endpoint, preview key, personal consent, notification receipt or generated
AI proposal is seeded for these capabilities. The additive push-preview metadata
migration runs through the normal migration chain before Demo initialization.
The existing typed links, source content and curated photos already cover the
remaining dependency presentation changes.

Both public personas use the same authorized relations, diary and Place read services.
The regression suite verifies private-label exclusion, typed planning links, source
retention after unlink, non-destructive ensure, and canonical reset restoration.
These new examples appear only on a new canonical creation or intentional reset;
redeploying or running `ensure` must not restore a link that a visitor removed.

For the existing public instance, run the reset in the **`eimir-demo`** Compose project
after both application images have been updated, using its existing project directory,
environment and volumes. The independent test instance is outside this lifecycle.
No repository merge by itself updates a running Demo or proves physical-device acceptance.

The canonical demo ships a hash-pinned set of curated real stock photos under
`backend/demo_assets/`. They are imported locally through upload registration, normal MediaStore
storage, finalize, validation/sanitization, thumbnailing, and normal binding. Runtime bootstrap and
reset never download media from a stock provider or hotlink an external CDN.

## Curated demo media

The repository carries the canonical media set in:

```text
backend/demo_assets/manifest.json
backend/demo_assets/images/
backend/demo_assets/README.md
```

The current set contains twelve real Pixabay stock photos, fourteen Wikimedia Commons photos, and two portraits supplied by the project owner (the persona avatars, see below). Each concrete source page was checked individually. The Pixabay files were published before **2019-01-09**; Pixabay's current terms identify content published before that date as CC0 content. The manifest records the real asset id, creator, source publication date, source-page URL, `CC0 1.0 Universal`, the Pixabay terms as the licensing basis, the date of the license check, SHA-256, MIME type, German alt text, and intended usage. Source URLs are provenance only and are never used as media URLs.

The Wikimedia Commons photos were each checked on their file page: only files released as `CC0 1.0 Universal` or into the public domain without an attribution requirement are accepted, and `validate-assets` rejects any other Commons license. Most are Unsplash photos imported to Commons under its CC0 template from before Unsplash's June 2017 license change; the manifest records the file page as both source and licensing basis. None shows a recognizable face, logo or readable private text.

### Partner distance on Wir

Both personas share their location with each other (`DISTANCE_AND_MAP`, indefinite), seeded at creation and reset with example positions: Lea at home in Saarbrücken, Alex on a work trip in Trier, matching the places of the story. A Demo visitor has no device position, so a Demo deployment answers the distance read from those seeded positions, reports it as fresh, and the Web client skips the device measurement and never publishes a visitor's position. The Wir heart therefore starts from the farthest step and plays the hop to the live one on a device's first view, and the map opens with the example areas. See the Demo example in `docs/product/design/references/wir-hero-heart-light/README.md`.

### Persona avatars

Lea and Alex each carry a portrait as their Account-global profile picture (`avatar-lea`, `avatar-alex`, WebP). They are AI-generated images of **fictional people** supplied by the project owner (manifest provider `eimir`, source URL inside this repository), not stock photos and not pictures of real people. The project owner is responsible for the rights to use them; the manifest records the source and date, not a third-party licence. To replace one, commit the new file under the same id, update its SHA-256, MIME type and alt text in `manifest.json`, and run `validate-assets`.

Seeding imports each avatar through the ordinary upload path and binds it with the profile service, exactly as a visitor's own avatar would be. Creation and reset seed them; a reset detaches and purges them first. `ensure` on an existing Space does not add them, so an existing Demo shows them after its next reset (the update script resets on every deployment).

Do not infer redistribution permission merely from the provider name. Current provider licenses may restrict standalone redistribution. A maintainer adding an image must check the concrete source page and applicable terms, commit the approved bytes locally, compute the exact hash, update all provenance fields, and run:

```bash
uv run python -m scripts.demo_space validate-assets
```

`validate-assets` does not open the database. Creation and reset run the same complete asset preflight before any demo mutation: manifest schema, required provenance, provider/source URL, local file existence, exact directory membership, SHA-256, decodable image type, MIME agreement, alt text, the historical Pixabay CC0 cutoff used by this curated set, and the CC0 or public-domain license of every Wikimedia Commons file. A failure aborts before accounts are created or existing demo media is purged.

The runtime image copies `demo_assets` explicitly and validates it during image build. There are no stock-site downloads at container startup. Seeding calls the existing attachment service (`create_upload` -> `open_upload` -> `complete_upload` -> `finalize_upload` -> validation) so normal size/type checks, image sanitization, thumbnails, MediaStore, and database bindings remain authoritative. No parallel demo storage exists.

Reset first validates the local catalog, then detaches all demo bindings and purges every attachment provider object before replacing the verified demo Space. The same local asset ids are re-imported in the same deterministic order, so repeated resets do not accumulate duplicate or orphaned media.

The seven album-like demo themes declared by `eimir.demo.story.CHAPTERS` use the existing Chapter model. eimir. currently has no separate Album product model, and this demo change intentionally does not add a DB column, API, or Web feature solely to simulate one.

### Maintainer flow for a new image

1. Inspect the concrete Pexels/Pixabay/Wikimedia Commons source page and its applicable redistribution terms.
2. Avoid identifiable people, logos, trademarks, and other third-party rights unless reviewed separately.
3. Download the approved image once into `backend/demo_assets/images/`; never add a runtime CDN URL.
4. Record real provider/asset/creator/license metadata and meaningful `alt_text_de`/`usage_context` values.
5. Compute SHA-256 over the exact committed file and update `manifest.json`.
6. Run `uv run python -m scripts.demo_space validate-assets` plus demo unit/integration tests.
7. Build the backend image to prove the packaged runtime contains exactly the validated set.

## Privacy canaries and presentation cleanup

The seed deliberately uses unmistakable owner-only canary tokens while its privacy fixtures are
assembled. They allow automated tests to detect leakage into the partner's Story, Search, Activity,
Notifications, Dashboard, and other shared read models.

Those tokens are **not product copy**. Before the completed canonical demo dataset is returned to
public callers, the presentation-normalization step replaces them with natural fictional values
such as private notes, dates, gift ideas, and private-list titles. The privacy class and ownership do
not change. Automated coverage verifies both properties: the internal tokens are absent from the
completed public demo data, and the natural private content still remains owner-only.

Do not solve presentation problems by weakening privacy tests or adding demo-only filtering
exceptions.

## Freemium / entitlement behavior

The entitlement service records a space-scoped `TEST_FIXTURE` grant named `canonical-demo-pro`.
Both Lea and Alex receive the current Pro capability catalog through the same tenant-scoped
endpoint and server-side checks as any other Pro Space. Self-Hosted filters out the Cloud-only
storage quota. Operational prerequisites such as a configured provider or media worker, platform
availability and each person's consent still apply. Daily Quote uses distinct personal preferences
for both personas through the ordinary preference service.

The demo keeps the Pro presentation of a Space without Pro: Pro marks in More and in
the app tour stay visible, and the Pro page lists the plan prices as information, so
visitors see which features belong to Pro while they can still use them. Real Pro
Spaces keep hiding the marks; the switch is the Web demo-mode flag only.

On Wir the demo offers the app tour once per browser session. It is an offer, not a
started tour: Start opens the tour, Later retires the offer for the session, and the
tour stays available from More like in every Space.

After updating the Demo backend image, run `demo-init` to grant Pro to the existing canonical
Space in place. The normal scheduled reset also grants Pro when it creates the next Space.
The earlier, narrower test grants are removed with the old Space during that reset.
Production forbids creating `TEST_FIXTURE` grants and excludes restored fixtures from its
entitlement evaluation.

## Practical QA loop

1. deploy/update the build under test; the public demo is ensured automatically;
2. reset the canonical demo Space when a fresh reference state is needed;
3. enter once as Lea and once as Alex in separate browser sessions;
4. exercise the changed screen at compact, medium, and expanded widths;
5. explicitly check the opposite persona for owner-only leakage; and
6. rerun the relevant automated tests before merge.

The canonical demo complements automated tests. It does not replace negative API cases, concurrency
tests, migration checks, authorization tests, or CI/security gates.
