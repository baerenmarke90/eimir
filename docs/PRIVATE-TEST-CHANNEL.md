# Private Cloud test channel in Arcane

Owner: #1351. This opt-in channel updates the existing `eimir-test` instance.
It is a private prerelease integration service with production runtime hardening,
not a public Demo or a supported product release. Released Production continues
to use [the protected promotion workflow](DEVELOPMENT-AND-RELEASE-ENVIRONMENTS.md).
Android APK publication remains the separate #1331/#1332 channel.

## Automatic publication

Every merge to `main` publishes the private test channel right away (#2096,
Product Owner decision 2026-11-20). The `push` to `main` starts the private-channel
jobs in `.github/workflows/release-publish.yml`; the merged pull request's checks
are the only verification. The full regression does **not** gate this test
instance. A newer merge cancels an unfinished build of an older one, so the
channel converges on the newest `main`. Product releases keep requiring the full
regression (see `docs/m6/IMMUTABLE-RELEASES.md` and #2100).

After a green full regression (nightly or manual), Nightly Regression Report also
starts the publisher with `private_test_channel=true`; it is a no-op when that
revision is already selected or `main` has moved on. A manual retry uses the same
dispatch, described under one-time setup below.

The publication jobs:

1. Publication requires the repository
   Actions variable `EIMIR_TEST_CHANNEL_ENABLED=true`, the owning repository and
   its `main` ref. The owning repository is `baerenmarke90/eimir` unless the variable
   `EIMIR_TEST_CHANNEL_REPOSITORY` names another one (see
   [Pinned Core repository](#pinned-core-repository-decision-0019)). Pull requests
   never receive publishing permissions.
2. For a merge (`push`), admits only the current `main` commit and skips the full
   regression. For a manual or report dispatch, checks once for the exact
   revision's newest dispatched full-regression runs of CI, Web
   Browser QA, CodeQL SAST (only where code scanning is available; see "In the private
   repository" below), Self-Hosted Deployment Guard, Self-Hosted Recovery and Media Video.
   Missing, pending, skipped, failed or cancelled workflows cannot admit a build.
   An unfinished candidate exits without building; the next required workflow
   completion retries it. No runner waits for other workflows. Completion events
   must originate from an owning-repository dispatched main run and match the exact checkout;
   PRs, forks, other branches and superseded revisions cannot admit publication.
   A revision already selected on the channel is not rebuilt on duplicate events.
   Completion queues are separated by source revision and event origin, so a late
   older or fork completion cannot evict the current candidate. Final publication
   retains pending candidates, remains globally serialized, and rechecks current
   main and all required checks before it can advance the channel.
   The full regression runs Browser QA for every tested main revision, including
   backend-only and operator changes.
3. Runs the channel contracts, then reuses Release Evidence with Android excluded:
   build-once runtime archives, hashes, SPDX SBOMs and verified attestations, or,
   where attestations are unavailable, the verified `supply-chain-state.json` record.
   The backend image is the default `pro` stage of `backend/Dockerfile`: the Core
   with the Pro plugin distribution `eimir-pro` (#2182).
   The private test channel additionally includes the restricted `media-runtime`
   derivative, built from that exact backend image, with its own archive, SPDX
   SBOM, provenance and offline verification. Release Evidence requires a fresh
   codec advisory check before building the derivative. An unreviewed finding or
   a failed feed check keeps the previous channel in place. Nothing builds on the
   Docker host.
4. Loads all three archives, verifies source/version/platform labels, publishes to the
   GHCR backend/Web/media packages (names and visibility: see "Private channel
   packages" below) and checks the exact registry manifests and
   pulled-back image identities. Docker pushes only `linux/amd64`, so containerd
   provenance indexes are not deployment references. The single registry
   manifest's config digest must match the exact config bytes in the verified
   build archive and a fresh pull-back save archive. Docker image IDs are not
   used as config digests because their meaning depends on the image store.
   Original evidence archives, SBOMs and GitHub attestations remain intact.
5. Publishes one generated commit on `deploy/eimir-test` after all three images exist.
   Current `main` and CI are rechecked before promotion. Ref updates are never
   forced, so a concurrent writer is refused.
6. Arcane Git Sync picks up that commit and redeploys the whole project.

`channel.json` binds the source SHA, root Compose hash, evidence run, archive/SBOM
hashes and all three OCI references. Generated `compose.yaml` is JSON (valid YAML and
Compose), exported from the canonical root Cloud profile. Only instance wiring
changes: existing resources, secret expressions, proxy aliases and image digests.
The FCM opt-in mount comes from the small canonical operator fragment and is
compiled inline; the generated channel still consists of the same three files.
No second maintained topology, bootstrap/reset service, database container or
public host port is added. Canonical migration/readiness dependencies are retained.

The 2026-11-02 video completion request authorizes the private test rollout.
The exporter includes canonical `cloud-video-worker`, pins its independently
verified image and enables new video admission in the API and worker roles only
after all exact-source media checks succeed. Publication refuses missing media
evidence and preserves the previous channel when any image fails. The media role
receives only its database/media configuration and keys; no SMTP, FCM sender mount
or personal photo-provider credential is passed. Its canonical read-only root,
private tmpfs, CPU/memory/PID limits and migration dependency remain intact.
General Cloud/Self-Hosted production admission still defaults off; this private
channel selection does not approve a public/store or general production rollout.

## Pinned Core repository (Decision 0019)

After the repository cut-over ([Decision 0019](decisions/0019-repository-split-and-cutover.md),
[runbook](CUTOVER-RUNBOOK.md)) the channel is published from the private Pro and release
repository `eimir-pro`, and the official image is built from a **pinned revision of the public
Core repository** `eimir-core` plus the Pro tree. The same workflows run in the throwaway
rehearsal repositories first. Every name is a plain Actions variable of the publishing
repository; none is a secret, and an unset or empty variable keeps the monorepo behaviour
described above exactly.

| Variable | Monorepo (unset) | Pro repository | Rehearsal (example) |
| --- | --- | --- | --- |
| `EIMIR_TEST_CHANNEL_REPOSITORY` | `baerenmarke90/eimir` | `baerenmarke90/eimir-pro` | `baerenmarke90/eimir-rehearsal-pro` |
| `EIMIR_CORE_REPOSITORY` | empty: Core is the same checkout | `baerenmarke90/eimir-core` | `baerenmarke90/eimir-rehearsal-core` |
| `EIMIR_TEST_CHANNEL_INSTANCE` | `eimir-test` | `eimir-test` | `eimir-rehearsal` |

Rules the publisher enforces before any registry or branch write:

- Repository names are `OWNER/eimir` or `OWNER/eimir-` followed by lowercase letters, digits
  and single hyphens. The Core repository must differ from the publishing repository and
  have the same owner. The workflow guard and the script both compare the running
  repository with `EIMIR_TEST_CHANNEL_REPOSITORY`.
- The instance name is `eimir-` followed by lowercase letters, digits and single hyphens.
  It derives the branch `deploy/<instance>`, the Compose project name, the database network
  `<instance>-data` and host `<instance>-postgres`, the two external stores
  `<instance>_cloud_media_data` and `<instance>_cloud_deletion_journal_data` and the proxy
  aliases `<instance>-api` and `<instance>-web`. A rehearsal instance therefore never
  attaches to the `eimir-test` database, stores or proxy aliases; it needs its own database
  project and both external volumes, created by the Product Owner in Arcane with fictional
  data only. The proxy network `mailcow-proxy` is shared.

### How a Core change reaches the test instance

The scheduled workflow **Core Advance** (`.github/workflows/core-advance.yml`, minutes 7 and
37 of every hour, runbook decision D2) runs in the publishing repository only:

1. **Plan.** It reads Core `main` and the Core revision that `channel.json` on
   `deploy/<instance>` selects. Equal: nothing to do. Core `main` must descend from the
   selected revision; a rewritten Core history fails the run and needs a manual decision.
2. **Pro tests.** For a newer Core revision the job "Pro tests against Core <SHA>" checks out
   exactly that revision and runs the Pro extraction dry run
   (`tools/ci/pro_extraction_dry_run.sh` of that Core revision, Pro from this checkout,
   unit and integration tests with PostgreSQL).
3. **Advance or report.** Only green tests dispatch the publisher with
   `private_test_channel=true`, `core_revision` and `core_advance_run`. A failed, cancelled or
   skipped test opens the issue **Core advance blocked** (or adds the revision to it) and
   fails the run. The same happens when the publisher run for that revision failed.

The publisher then admits the build only when:

- the dispatch names a Core Advance run of this repository on `main` at the same Pro
  revision, and that run's job "Pro tests against Core <SHA>" for exactly this Core revision
  succeeded (checked through the Actions API, not taken from the inputs). When a Pro merge
  landed while the tests ran, the publisher skips without a failure and the next Core
  Advance run tests the new Pro revision;
- the Core revision is on Core `main` and descends from the selected Core revision (the pin
  only moves forward, also against a concurrent publication);
- the Pro revision is still the current `main` and the pair is not selected already.

Release Evidence checks out the pinned Core revision, lays the Pro tree over it and builds
the backend, Web and media images from that one tree. The composition copies only tracked
Core files and refuses the build when the Core revision contains `backend/pro/` or
`backend/admin/`, when the Pro tree would replace a Core file with different content, when
the Pro tree lacks the official uv workspace (`backend/pyproject.toml`, `backend/uv.lock`)
or a plugin project file, or when the `[project]` table of `backend/pyproject.toml` differs
between Core and Pro (a Core dependency change needs a Pro pull request that updates the
workspace files). Core CI files and the repository documents (`README.md`, `LICENSE` and
similar) of the Pro tree stay as they are. `evidence-index.json` and `channel.json` bind
both revisions: `sourceRevision` is the Pro revision and `coreSource` names the Core
repository and revision. The generated `README.md` names both.

A merge to Pro `main` (push) rebuilds with the Core revision the channel already selects.
When the channel selects no Core revision yet, for example right after the deployment
branches were seeded from the old repository, the push run fails and asks for Core Advance;
dispatch **Actions -> Core Advance -> Run workflow** once. In this mode full-regression
completions and the Nightly Regression Report do not start the publisher.

**A blocked revision is not tested again** while its issue is open, so a persistent failure
is visible once and does not cost a test run every 30 minutes. Fix the cause (usually a Pro
pull request against the new Core), then close the issue or dispatch Core Advance with
**retest**. A newer Core revision is tested as usual.

**Credentials.** Nothing is stored in the Core repository. `GITHUB_TOKEN` of the publishing
repository reads a public Core. Only a private Core repository (the rehearsal) needs the
secret `EIMIR_CORE_READ_TOKEN` in the publishing repository: a fine-grained personal access
token limited to that one Core repository with **Contents: read** (Metadata read is implied),
expiring after the rehearsal. It is used for the Core checkout and the Core API reads only.
Core Advance itself has `contents: read`, `actions: read`/`write` (dispatch) and
`issues: write`; it never writes code, packages or branches.

**Cost.** In a private repository every scheduled run is billed: the plan job alone uses about
one runner minute per run (about 48 per day when nothing changes). In the monorepo every job
is skipped at no runner cost.

**Rollback.** Unchanged: switch the Arcane sync to the rollback branch or turn Auto Sync off
([Rollback](#rollback)). To stop following Core, disable the Core Advance workflow; the
channel keeps the last selected pair and Pro merges keep rebuilding with it.

## One-time GitHub setup

Merge the implementation PR through ordinary required checks. Then:

1. Under repository **Settings → Secrets and variables → Actions → Variables**,
   add `EIMIR_TEST_CHANNEL_ENABLED` with value `true`. It is not a secret.
2. Set the variable before merging to let the first full regression publish the channel.
   To retry after checks finish, run **Actions → Publish Immutable Release → Run workflow**,
   branch **main**, with **private_test_channel=true**, release version `0.0.0`,
   and **confirm_publish=false**. The private selector excludes all product-release
   jobs; the placeholder version is unused. Subsequent nightly regressions are automatic.
3. If package access is not inherited, grant this repository **Write** under each
   channel package's Actions access settings (the packages named in "Private channel
   packages" below).
   Only the publisher job requests package and channel-branch write permissions.
4. If a ruleset protects `deploy/eimir-test`, allow the channel publisher under
   that branch's policy. Do not relax `main` protections. A rejected branch write
   keeps the previous channel selected.
5. Confirm a successful publisher and the three files `compose.yaml`,
   `channel.json`, `README.md` on `deploy/eimir-test`; there must be no `.env`.

The workflow cannot change package visibility. See "Private channel packages" below for
the mandatory visibility step after the first publication of any new package name, and
configure a read-only package credential in Arcane's Container Registries, never in
Compose, a Git URL or the application environment.

## Private channel packages (Decision 0019, phase 0b)

Images built by this channel contain the Pro code, so the channel publishes to **private**
packages `ghcr.io/baerenmarke90/eimir-cloud-backend`, `eimir-cloud-web` and
`eimir-cloud-media` ([#2202](https://github.com/baerenmarke90/eimir/issues/2202)). The
repository stays public until the cut-over. The former public packages `eimir-backend`,
`eimir-web` and `eimir-media` receive no new versions and stay as the rollback until the
Product Owner approves their retirement, one package at a time and not before 2026-11-30.
Product-release (Self-Hosted `v0.x`) images are not part of this channel and keep their
names.

Two plain repository **Actions variables** can change the publisher. Neither is a secret.

| Variable | Values | Effect |
| --- | --- | --- |
| `EIMIR_TEST_CHANNEL_PACKAGE_PREFIX` | unset/empty (default `eimir-cloud`), or `eimir` for the legacy public packages | Package name prefix. Only `eimir` or `eimir-` followed by lowercase letters, digits and single hyphens is accepted; anything else refuses publication before any push. `eimir` is the explicit rollback to the old public packages; deleting the variable does **not** roll back. |
| `EIMIR_TEST_CHANNEL_PROMOTE` | unset/empty or `true` (default), or `false` | `false` stages: all three images are pushed and verified and the generated files are produced, but `deploy/eimir-test` is **not** advanced. Any other value refuses publication. Optional; not part of the standard flow. |

The job summary of the publisher lists the three pinned references and whether the channel
was promoted or only staged.

## In the private repository: no attestations and no CodeQL (Decision 0019, D5)

After the cut-over this channel is published from the private `eimir-pro` repository of a
personal account. GitHub offers neither artifact attestations nor code scanning there. The
Product Owner accepted that on November 25, 2026 (cut-over runbook, decision D5); the full
contract is in [SBOM and attestations, section 11](m6/SBOM-ATTESTATIONS.md#11-repositories-without-attestations-or-code-scanning-decision-0019-d5).

| Variable | Where | Value | Effect |
| --- | --- | --- | --- |
| `EIMIR_SUPPLY_CHAIN_EXCEPTION` | `eimir-pro` only; never in `eimir-core` | `decision-0019-d5` | Accepts the missing attestations and CodeQL on a private personal repository. Without it the evidence build stops there; on a repository with the capabilities it is refused. |

With the variable set:

- Release Evidence records `attestation` and `codeScanning` as `unavailable`, with the
  reason and the repository, in `supply-chain-state.json` inside the checksummed evidence;
  the attestation job verifies that exact record instead of attestations and refuses
  any bundle next to it;
- the channel gate and the nightly regression do not require CodeQL; every other
  required workflow still has to be green;
- the job summaries and a notice annotation name the gap, so it is never a silent pass.

What the test channel then proves: the exact archives, hashes and SPDX SBOMs of one
source revision, the registry digests checked against them, and the private package
check. What it does not prove: a signed build provenance or SBOM claim, and a CodeQL
analysis. The follow-ups before any Self-Hosted delivery of Pro images are a free Python
security linter (for example Bandit) and key-based image signing; neither is implemented
yet.

### New packages start public here: set them to Private (mandatory)

GitHub's documentation says a package is private when it is first published. The first
publication of the `eimir-cloud-*` packages disproved that: all three were created
**public** and an anonymous manifest request returned HTTP 200. The probable cause is the
`org.opencontainers.image.source` label, which points at the public repository (the cause
is not confirmed). The Product Owner set the three packages to Private by hand; afterwards
the anonymous request returned HTTP 403, and the next publisher run (45161925807) still
wrote to the private packages.

For **every new package name** (the three above are done; a future repository or name
creates new ones):

1. Publish once (optionally with `EIMIR_TEST_CHANNEL_PROMOTE=false`).
2. Immediately open each package (profile -> Packages -> the package -> **Package
   settings** -> **Danger Zone** -> **Change package visibility**) and choose **Private**.
   Never choose Public: GitHub does not allow making a package private again.
3. Check anonymously. A private package must answer 401, 403 or 404, never 200:

   ```sh
   package=eimir-cloud-web   # repeat for backend and media
   digest=sha256:...         # the digest from the job summary
   token=$(curl -s "https://ghcr.io/token?service=ghcr.io&scope=repository:baerenmarke90/$package:pull" \
     | python3 -c "import sys, json; print(json.load(sys.stdin)['token'])")
   curl -s -o /dev/null -w '%{http_code}\n' -H "Authorization: Bearer $token" \
     -H "Accept: application/vnd.oci.image.manifest.v1+json" \
     "https://ghcr.io/v2/baerenmarke90/$package/manifests/$digest"
   ```

**The publisher enforces the check.** Before it exports or promotes anything, the publisher
requests every pushed digest anonymously. Any HTTP 200 fails the job and names the public
packages; set them to Private and use **Re-run failed jobs**. Any other answer than 401,
403 or 404 (for example a rate limit or a server error) also fails the job, because privacy
is then unproven. The legacy prefix `eimir` is exempt: those packages are public on purpose.
The check detects, it cannot prevent: GHCR creates the package at the first push, so a new
name is publicly readable for the short time until you set it to Private. GitHub's REST API
for packages only lists, reads, deletes and restores packages (checked 2026-11-23), so the
publisher cannot set visibility itself. If GitHub still refuses the first push of a new
package, open the package settings and use **Manage Actions access -> Add Repository** with
the Write role, then re-run the failed job.

### Switch procedure for a new package name (each step needs the Product Owner's approval)

This is how the move to `eimir-cloud-*` was done and how a future name is introduced.

1. Create a rollback branch from the current tip of `deploy/eimir-test` (the publisher never
   writes to it); for the move to `eimir-cloud-*` it is `deploy/eimir-test-rollback` and holds
   the old public digests.
2. Optionally set `EIMIR_TEST_CHANNEL_PROMOTE=false`: the next merge to `main` stages the new
   images and the test instance keeps running on its previous images.
3. Set the new packages to Private and check them anonymously (previous section).
4. Prove the pull before promoting. A pull of a public image succeeds with or without a
   credential and proves nothing, so use a private one:
   - create a personal access token (classic) with **only** `read:packages` (fine-grained
     tokens cannot access Packages), valid for about 12 months, and save it in Arcane under
     Images -> Registries (host `ghcr.io`, username `baerenmarke90`, the token as password).
     Arcane selects credentials by host name. Never put the token in Compose, a Git URL,
     the application environment, an issue or the repository;
   - in Arcane, pull one staged image by its digest from the job summary
     (Images -> Pull Image, for example `ghcr.io/baerenmarke90/eimir-cloud-web@sha256:...`).
5. Promote: set `EIMIR_TEST_CHANNEL_PROMOTE=true` or delete the variable. The next merge
   advances `deploy/eimir-test`; Arcane Git Sync redeploys on the new images. Check that the
   containers are healthy and that the app signs in.
6. Retire the old packages only after at least 7 days of healthy operation, only with explicit
   approval per package, and never before the date above. GitHub refuses deletion of a public
   package with a version above 5,000 downloads; then use GitHub Support. Deleted packages
   can be restored for 30 days.

### Rollback

1. In Arcane open the `eimir-test` Git Sync, change the branch to `deploy/eimir-test-rollback`
   and sync. This does not depend on the publisher and works while the old public packages
   exist.
2. Set `EIMIR_TEST_CHANNEL_PACKAGE_PREFIX=eimir` **explicitly**. The default is now
   `eimir-cloud`, so deleting the variable does not roll back; with `eimir` the next merge
   publishes to the old public names again (no privacy check applies to them).
3. To return, set the Arcane branch back to `deploy/eimir-test` and delete the prefix
   variable (or set it to `eimir-cloud`).

A redeploy is not a database rollback (see [Self-Hosted Recovery](SELF-HOSTED-RECOVERY.md));
the old and new images carry the same code revision at the switch, so no schema change is
involved. When the registry token expires, running containers keep running but new pulls
fail until a new read-only token is saved in Arcane.

## Preserve the existing instance

Before linking Git Sync, retain the current Compose/environment and a coordinated
recovery point for PostgreSQL, media and the forward deletion journal. See
[Self-Hosted Recovery](SELF-HOSTED-RECOVERY.md). Redeploy is not database rollback.
Media mirror, standby host, database history and restore drills for this instance at
go-live: [Go-live recovery](operations/go-live-recovery.md).

Use the **existing** `eimir-test` project. Expected resources:

| Resource | Existing identity |
| --- | --- |
| Separate database project | `eimir-test-db` |
| Database network/alias | `eimir-test-data` / `eimir-test-postgres` |
| PostgreSQL role/database | `sidebyside` / `sidebyside` |
| Proxy network | `mailcow-proxy` |
| Media volume | `eimir-test_cloud_media_data` |
| Forward journal volume | `eimir-test_cloud_deletion_journal_data` |

Both application volumes are external: missing stores refuse deployment instead
of creating empty replacements. Keep the project, passwords, cursor key,
encryption keyring/active key ID and journal instance ID. Never bootstrap again.

The old operator Compose held some non-secret settings inline. Move those existing
values into Arcane's environment once using
[`private-test-channel.env.example`](../deploy/private-test-channel.env.example).
**Append missing values; do not replace the current environment with the example.**
Keep these existing values unchanged:

```text
POSTGRES_PASSWORD
EIMIR_SMTP_PASSWORD
EIMIR_MAIL_FROM
EIMIR_CURSOR_SIGNING_KEY
EIMIR_ENCRYPTION_KEYS
```

Add the current instance values for:

```text
EIMIR_PUBLIC_BASE_URL
EIMIR_ALLOWED_HOSTS
EIMIR_ENCRYPTION_ACTIVE_KEY_ID
EIMIR_ACCOUNT_DELETION_INSTANCE_ID
EIMIR_SERVER_ADMIN_EMAILS
EIMIR_WEBAUTHN_RP_ID
EIMIR_WEBAUTHN_ORIGINS
EIMIR_SMTP_HOST
TRUSTED_PROXY_IPS
```

Allowed hosts JSON includes the public hostname, `localhost` and `127.0.0.1` for
loopback readiness. WebAuthn origins use the exact public HTTPS origin. Values
are required rather than regenerated. Filled values, account emails, SMTP
credentials, keys and the journal UUID never enter the generated Git branch.

The SMTP login is `EIMIR_SMTP_USERNAME` from the instance environment. When it
is unset, the generated Compose falls back to `EIMIR_MAIL_FROM`, so instances
that use a bare sender address as login keep working unchanged. Compose
interpolation cannot remove a display name, so an instance whose
`EIMIR_MAIL_FROM` has the form `Name <address>` must also set
`EIMIR_SMTP_USERNAME` to the mailbox login; otherwise the whole From value is
sent as the SMTP username and the login fails.

## Optional HeartMoment voice notes

With the verified same-revision media image selected, the generated API, general
worker and restricted media worker retain the instance-local
`EIMIR_AUDIO_UPLOAD_ENABLED` expression. It defaults to `false`; publishing never
freezes the runner's value. Without the reviewed media role, audio admission
remains disabled even if a source or operator setting requests it.

To enable the accepted Free/Core voice-note feature, append or update only
`EIMIR_AUDIO_UPLOAD_ENABLED=true` in the existing `eimir-test` Arcane environment,
sync the corrected channel, and redeploy the existing project. Confirm the
restricted `cloud-video-worker` is running; it processes audio and video jobs.
Do not replace the existing environment or change any credentials or stores.

After restarting the app, the authenticated `/api/v1/auth/capabilities` response
must report `audioProcessingEnabled: true`. Existing test.50 already contains the
UI: **+ → HeartMoment → Voice note**, then record or choose an audio file and
save. No new APK is required. Verify upload, processing, saved playback and
parent visibility on the actual instance. Turning the setting off preserves
authorized reads, deletion and essential export. See
[the audio processing contract](operations/video-uploads.md#heartmoment-voice-intake-1671).

## Optional personal photo sources

The generated API/worker environment retains instance-local expressions for
`EIMIR_PHOTO_SOURCES_ENABLED` (default true), `EIMIR_GOOGLE_PHOTOS_CLIENT_ID`
and `EIMIR_GOOGLE_PHOTOS_CLIENT_SECRET` (both empty by default). Publishing never
reads or freezes these operator values into Git. Existing local picking and
source disconnect remain available when new source tasks are disabled.

Append the existing approved Google Web OAuth app values to the existing Arcane
environment, without replacing any current key or setting. Register the exact
`${EIMIR_PUBLIC_BASE_URL}/api/v1/photo-sources/google/callback` redirect (one slash).
This is the product callback; the older standalone probe callback is separate.
Google stays hidden until configured and still requires the operator's appropriate
testing audience/verification. Personal Immich requires no shared operator key.
See [the source contract](product/integrations/1444-photo-source-delivery.md).

Google import remains blocked by the application gate (#1467). The only path past it is the
private-test eligibility: `EIMIR_GOOGLE_PHOTOS_TEST_ACCOUNT_EMAILS` is a JSON list of at most ten
verified Account email addresses (empty by default). An Account may use the Google import only when
one of its **verified** addresses is listed and photo sources, required encryption, an HTTPS public
address and a valid Google OAuth configuration are all in place; the `integration.external_sync`
entitlement and every ownership check still apply, and demo instances never qualify. Emptying the
list stops polling and reading immediately; cancelling and cleanup keep working. The list is
operator-local, never committed, and not a production enablement: independent review and the
remaining acceptance in #1467 are still required before the gate itself changes.

Operator notes: list only addresses that the intended tester has already registered and verified,
because whoever first verifies a listed address owns that match (relevant when an OIDC provider marks
addresses as verified). Settings are cached per process, so a change to the list takes effect after the
API is restarted or redeployed.
## Optional support reports

The generated API/worker environment retains the instance-local expression
`EIMIR_SUPPORT_REPORTS_ENABLED` (default false, #2189). Keep it false until the admin
reader for the reports exists; the channel never freezes a runner value into it.

The operator plugin settings `EIMIR_PLUGINS` (default `pro`), `EIMIR_ADMIN_TRACKER`,
`EIMIR_ADMIN_GITHUB_REPOSITORY` and `EIMIR_ADMIN_GITHUB_TOKEN` are instance-local
expressions as well (#2266); name `admin` in `EIMIR_PLUGINS` to load the Reports section.

## Optional calendar sync

The generated API/worker environment retains instance-local expressions for
`EIMIR_CALENDAR_SYNC_ENABLED` (default true), `EIMIR_GOOGLE_CALENDAR_CLIENT_ID`
and `EIMIR_GOOGLE_CALENDAR_CLIENT_SECRET` (both empty by default). CalDAV needs no
operator value. Private CalDAV hosts are a Self-Hosted option and are never passed
to this Cloud-profile channel.

To offer Google Calendar, append the Google Web OAuth client values to the existing
Arcane environment without replacing any current key, register the exact
`${EIMIR_PUBLIC_BASE_URL}/api/v1/calendar-sync/google/callback` redirect, enable the
Google Calendar API and add the `calendar.calendarlist.readonly` and `calendar.events`
scopes. The Google Photos client may be reused when both redirects are registered.
Redeploy so API and worker read the values. While the Google app is in testing,
only listed test users can consent and Google expires their grants after seven days.
See [calendar sync operations](product/integrations/1895-calendar-sync.md).

## Configure the selected live FCM transport

The Product Owner selected FCM-only operation on 2026-11-01, superseding the
earlier dual-transport rollout plan. The `eimir-test` channel explicitly requires
FCM configuration. Generic canonical Cloud/Self-Hosted remains default-off; this selected
instance must not appear push-ready merely because an APK contains Firebase.
Append these operator inputs to its existing local environment:

```text
EIMIR_PUSH_FCM_PROJECT_ID=eimir-production
EIMIR_PUSH_FCM_ANDROID_PACKAGE=de.eimir.app
EIMIR_PUSH_FCM_CREDENTIALS_HOST_FILE=/ABSOLUTE/PRIVATE/HOST/PATH/sender.json
```

The operator-owned Firebase project is `eimir-production`, configured under the
business account on 2026-11-01. Its public project number/sender ID is
`742745449123`; the approved new
Android package is `de.eimir.app`. This new installation does not imply deleting
an old app or its data.

Install the dedicated Google sender credential through the authorized private
operator channel. It must be a regular private host file outside the checkout/Git
Sync directory. The generated Compose maps that host source read-only to
`/run/secrets/eimir-fcm-sender.json` in **cloud-api and cloud-worker only**, fixes the
application `EIMIR_PUSH_FCM_CREDENTIALS_FILE` to that container path, and refuses to
create a missing host source. Web and migrate receive neither the file nor FCM
settings. The host-path input is not an application environment variable.

UID **10001** must be able to read the file; verify effective ownership and a
restricted file/group mode without printing bytes. Do not make it world-readable.
Never paste credential JSON into `.env`, Compose, Git, terminal arguments,
screenshots, issues, container images, CI logs or artifacts. The same sender file
is accessible to API and worker as an explicit operating boundary, although only
the worker sends. API registration and configuration reads perform no Google call.

The current adapter accepts a validated service-account credential file and does
not discover ambient ADC. The repository contains no evidenced ready-to-use WIF
setup for this host. A renewable host identity would require an explicitly reviewed
external-account configuration/loader path; GitHub workflow OIDC does not supply a
continuous Arcane runtime credential. The service account must belong to the
configured project; do not use a general Owner/Editor identity or a user's local ADC.

Keep **Sync Files off**. The publisher exports only unresolved operator expressions
and the compiled safe mount; it never reads a sender file or requires an adjacent
credential/helper file on `deploy/eimir-test`. Do not append the optional source
fragment again to this generated channel. If installation or authorization is not
complete, retain the last known running instance and leave rollout pending;
publication is not evidence that push is configured or delivered.

## Connect Arcane once

Follow the upstream [Git Sync documentation](https://getarcane.app/docs/docker/git-sync)
for the installed Arcane version:

1. Add `https://github.com/baerenmarke90/eimir.git` under **Customization → Git
   Repositories**. Use a read-only repository credential if required.
2. Under the target environment's **Git Syncs**, add a **Pull** sync and select
   the **existing eimir-test project**, not a new project.
3. Branch: **deploy/eimir-test**. Compose path: **compose.yaml**.
4. **Sync Files: off**. This runtime needs no adjacent file or lifecycle hook;
   its local `.env` and separately installed private host credential remain outside
   the sync and are never published by this channel.
5. **Auto Sync: on**, interval **5 minutes**. **Redeploy After Sync: on**.
6. Save and inspect the first deployment. Connect only after the preserved
   environment and exact trusted proxy setting are ready.

The first pull replaces the local Compose. Service names and existing stores
remain the same. The separate database project and NPM are outside the sync.
Keep NPM routing to `eimir-test-web:8080` and `eimir-test-api:8000`.

**Sync from Git** updates immediately. For manual control, leave Auto Sync off
and sync when convenient. Redeploy the whole project; do not independently
update the three backend roles. Generic image auto updates do not advance pinned
digests; this Git channel selects the complete version pair.

## HTTPS_REQUIRED

The API trusts forwarded HTTPS headers only from its configured proxy hop. If
public HTTPS returns `HTTPS_REQUIRED`, inspect NPM's current source IP on
`mailcow-proxy` in Arcane and put that exact address into `TRUSTED_PROXY_IPS`.
Confirm NPM sends `X-Forwarded-Proto $scheme` directly to the API. Do not trust `*`
or the whole shared Mailcow subnet. Keep API calls out of the Web proxy hop.

NPM's IP may change after recreation unless its address is deliberately stable.
Check the hop when recreating NPM. New application images cannot repair a wrong
proxy address.

## Verify and recover

After migration and API health succeed in Arcane:

```bash
python3 scripts/deployment_smoke.py \
  --base-url https://YOUR-TEST-HOST \
  --expected-revision SOURCE-SHA-FROM-CHANNEL-JSON
```

This checks Web/API revisions and database readiness. Cloud sign-in and native
email-link acceptance still require the real user journey; the password smoke
option is not supported in Cloud mode.

A successful publisher means the image pair and Git configuration exist. It does
**not** attest that a private Arcane instance pulled/deployed it. Arcane events,
container logs and public smoke establish that boundary. Partial/stale builds or
branch races cannot advance a partial pair. Registry outage may prevent pulls;
the server never rebuilds source.

Push acceptance additionally requires the selected signed `de.eimir.app` APK and
real FCM end-to-end evidence through an existing notification-producing action.
Distinguish configured transport, accepted provider request, received wake and
displayed/tapped notification. Record exact source/image/APK/signing identity,
transport/distributor, Android version and scenario; never include raw FIDs,
subscriptions, activation IDs or credentials. Cover background/process restore,
target refresh, Account/API/provider change, permission denial/re-enable,
disable/signout, stale/duplicate wake, Quiet Hours/digest, privacy/membership
rechecks, provider failure and recovery. No force-stop or 100% delivery promise.

For sender rotation, install replacement authority, recreate API/worker to replace
cached credentials, verify auth and actual delivery, then revoke the old authority.
Keep the encryption keyring and existing stores untouched. Urgent revocation may
cause sanitized send failures while in-app notifications remain accessible;
restoring authority does not require a database reset. FCM and UP reuse the same
queue/policy and do not imply new events, analytics or a public Cloud launch.

Plain Compose redeploy may stop the old app before a failed migration is reported.
No zero-downtime or automatic database rollback/restore is promised. Pause Auto
Sync before recovery. Previous channel commits retain exact image references;
select one only if compatible with the current schema, otherwise use a tested
forward fix or coordinated restore. Retain referenced GHCR digests for recovery.

## Reuse and business review

Reuse: OCI/GHCR, existing Release Evidence/attestation, Compose's resolver, GitHub
Actions/Git Data and Arcane Git Sync. Only eimir-specific trust checks, instance
wiring and atomic promotion require code; no new runtime service/dependency.
GitHub build minutes, artifact retention and registry storage are operator costs
under GitHub service terms. Arcane and Compose remain the existing replaceable
tools under their upstream licenses. Only source/image/build metadata flow to
GitHub; runtime data and secrets stay local to the operator.

No business/freemium impact: no Free/Core or Premium classification, entitlement,
quota, ownership, export or downgrade behavior changes. No end-user provider
setup is added. Released Self-Hosted/Production contracts remain unchanged.


## Optional server-local AI

For tag proposals, the application channel forwards the
optional `EIMIR_RECAP_AI_URL`, `EIMIR_RECAP_AI_MODEL` and
`EIMIR_RECAP_AI_TIMEOUT_SECONDS` expressions to API and worker. Keep local inference in a separate Arcane project on `eimir-test-data`,
so an application Git Sync update does not remove an operator-added service.
The complete CPU-only setup, model download commands, fallback and disable path
are in [Local AI](LOCAL-RECAP-AI.md). No public model port or paid API is
required; existing application image/digest admission remains unchanged.
