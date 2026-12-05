# Temporary Android test channel

Owner: #1331. Scope: Philipp and his partner, using real registration, sign-in,
partner onboarding and everyday product flows before public release.

The only product UI remains `web/`, packaged by Capacitor. The test API origin is
`https://app.eimir.de`. **This is a regular persistent installation, not
public Demo mode.** Backend provisioning follows app preparation. Do not enable
Demo entry, reset timers, synthetic memberships or Premium overrides. Full
connected acceptance is pending until that installation exists.

## Native email entry for the private installation

The private installation uses the Cloud authentication policy to exercise
self-service registration with real SMTP; Cloud disables local passwords.
The initial `0.2.0-test.1` APK registered only the OIDC native callback, so it is
not the installation candidate for this Cloud mail flow. Use the higher-version
same-key `0.2.0-test.2` candidate with HTTPS email entry support instead.

The sideload manifest declares verified App Links only for the five existing
email-proof paths on `app.eimir.de` (and, until installed builds have moved, the former test host `demo.eimir.ur-cloud.de`). React validates the configured HTTPS
origin, bounded token and exact allowed path, then passes the proof in memory to
the existing IdentityEntry consumer. The shared `useIdentityEntry` intake waits for session restoration and processes
a same-account invitation even when already signed in. A callback for a different
Account leaves the current session intact and revokes the newly issued session;
external callbacks wait in memory until protected drafts/saves close. It also
accepts the exact pre-upgrade signup invitation fragment. The obsolete separate
`nativeEntryLinks` listener has been removed. No token is
stored in history, native preferences or logs. Cold/warm delivery, duplicate and
late events use one subscription boundary. Browser authentication and the
existing OIDC callback remain independent.

The TLS proxy must serve `/.well-known/assetlinks.json` with HTTP 200, JSON content
type and the test certificate fingerprint recorded below. Configure Android's supported
links if the OS verifier has not enabled them. Actual OS verification and emailed
proof -> native session still require device acceptance; JavaScript bridge tests
do not establish them. See [email entry preflight](product/design/references/1331/native-email-entry.md).

## Build and signing identity

### Unattended GitHub test delivery

The sole writer workflow, `.github/workflows/release-publish.yml`, owns repeatable
Android test delivery. Its test jobs run automatically on pushes to the existing
allowlisted channel branch `release/android-test.14-20261026`. The branch name is
retained as an access boundary; subsequent test version numbers come from the plan,
not from that branch name. Product release and private Web/API publishing retain
their separate existing guards.

Configure the next test release by committing `.github/android-test-release.json`
on that branch after the intended APK source has passed its required checks:

```json
{
  "schemaVersion": 1,
  "sourceRevision": "<full checked 40-character commit SHA>",
  "versionName": "0.2.0-test.15",
  "versionCode": 15,
  "previousVersionName": "0.2.0-test.14",
  "notesFile": "docs/releases/android-test-0.2.0-test.15-notes.txt"
}
```

The notes file must already exist in the selected source. Use a strictly higher
versionCode and the corresponding `test.N` suffix. Never put credentials, keys,
arbitrary URLs or alternative signing identities in this plan. The canonical package,
origin and canonical certificate stay fixed after the explicit test.39 package
boundary below. Plan validation rejects unknown fields,
moving refs, unsafe notes paths, inconsistent versions and noninteger codes.

The owner explicitly authorized unattended publication on 2026-10-26. The
`android-test-release` Environment now has no required reviewer; its exact branch
allowlist and all four signing secrets remain in use. No production Environment
approval setting was changed. Do not broaden this allowlist implicitly.

For a new plan, the workflow checks the exact APK source, verifies the predecessor,
builds the unsigned validation variant, runs sideload lint and actual policy/catalog
JVM tests, confirms the canonical eimir keystore certificate, signs the release APK and
verifies the actual package/signature/version/source identity. The one-time
test.38 → test.39 boundary checks the exact old/new packages and versions as
well as both signatures. At that boundary the existing canonical fcm.2 APK was
additionally verified as a same-package/same-key predecessor. The fcm.2 release was
removed on 2026-11-21 (Product Owner decision to retire old test releases); the
preflight now verifies that the published predecessor release (the previous test
version) is signed by the protected canonical certificate, and a fresh-package
transition can no longer be verified. Only the legacy app remains a separate
installation; existing de.eimir.app installations update in place. APK inspection uses
an SDK view containing **only build-tools 36.0.0**: a runner may also have 37 installed,
whose human-readable signer output is incompatible with the existing helper parser.

It then follows the draft-first/marker-last publication sequence below. Anonymous
verification downloads all four public files, checks GitHub asset digests and byte
counts, binds marker/checksum to the APK, and checks the embedded regular-mode source
identity. Only transient missing-publication/HTTP propagation responses are retried
within a 90-second retry window; deterministic identity or hash failures stop at once.

If an identical plan is already published, the unprivileged job verifies its immutable
public assets and completes without signing, rebuilding, rewriting or requesting
secrets. A conflicting/incomplete publication fails closed. This makes routine later
pushes and verification retries safe. A published APK is never replaced to fix a
verification race; real content corrections require a new higher version.

Only explicitly selected test releases are automated. This does not publish every
main commit as an Android APK, accept a draft foundation into main, or certify
physical-device upgrade/data continuity, OS App Links or public/store readiness.

### Local build and signing

Requirements: clean committed checkout, locked Web dependencies installed, Java
21, Android SDK 36 and build tools, Python 3, and the existing Gradle wrapper.
No release workflow dispatch is needed. Normal required PR CI remains intact.

Provide the durable signing environment through the existing protected mechanism:
`EIMIR_RELEASE_KEYSTORE`, `EIMIR_RELEASE_KEYSTORE_PASSWORD`,
`EIMIR_RELEASE_KEY_ALIAS` and `EIMIR_RELEASE_KEY_PASSWORD`. Never commit keys,
passwords, recovery files or signed APKs. Use the existing independent canonical key already used by fcm.1/fcm.2, not the
legacy test key (#1395). The protected Environment and branch allowlist remain
unchanged. If its existing bindings do not expose the canonical key, publication
fails at the fingerprint gate; do not substitute another key or change protection
settings. The existing public Android client input is supplied through
`EIMIR_ANDROID_GOOGLE_SERVICES_JSON` with `ANDROID_FIREBASE_PROJECT_ID=eimir-production`.
The build validates the input and verifies all four compiled Firebase resources;
missing/mismatched configuration cannot publish a silently unconfigured APK.

Public SHA-256 certificate fingerprint for canonical de.eimir.app releases:

```text
1d403a18b4d3694f8e5fd9853906a60c012644d23e5a3a1ef40819b119cb1da9
```

Package identity is **`de.eimir.app` from test.39 onward**, following the Product
Owner's explicit 2026-11-02 publication request and the fresh-package decision in
#565. Test.1–test.38 used `de.sidebyside.app`; their immutable metadata remains
verifiable. Install test.39 directly from its release APK, open the new eimir.
app and sign in to the existing Account on the same server. Android keeps the
former app and its local sandbox separate. Do not uninstall or clear it, copy
credentials across packages, or claim an in-place upgrade/local-data migration.
Server-side Account, Space and saved content retain their existing identities.

The existing canonical eimir signer is retained. The legacy test.38 signer is
checked independently against its immutable historical pin. The publisher explicitly
admits only the exact test.38/code 38 → test.39/code 39 package boundary, verifies
fcm.2/code 2 as a same-package/same-key canonical predecessor,
and records fresh-install semantics in acceptance evidence. All later updates
must preserve `de.eimir.app` and increase versionCode as usual. The new native
catalog fully validates and skips only historical legacy-package test.1–test.38
markers; malformed or foreign-package metadata still fails closed. The old app
cannot install a differently named package through its existing updater.

Do not reuse an RWN or legacy test signing key for the canonical eimir package.
Installing over a differently signed prior APK is rejected by Android; do not
solve that by deleting user data.

```bash
export ANDROID_FIREBASE_PROJECT_ID=eimir-production
# EIMIR_ANDROID_GOOGLE_SERVICES_JSON contains the existing public Android client JSON.
python scripts/android_firebase_configuration.py prepare
python scripts/android_test_release.py build \
  --version-name 0.2.0-test.39 --version-code 39 \
  --output-dir /protected/artifacts/test-39
python scripts/android_firebase_configuration.py verify-apk \
  /protected/artifacts/test-39/eimir-android-test-v0.2.0-test.39.apk \
  --analyzer "$ANDROID_HOME/cmdline-tools/latest/bin/apkanalyzer"

python scripts/android_test_release.py package \
  --apk /protected/artifacts/test-39/eimir-android-test-v0.2.0-test.39.apk \
  --certificate-sha256 "$EIMIR_TEST_CERTIFICATE_SHA256" \
  --notes-file /protected/artifacts/notes.txt \
  --asset-repository O/eimir \
  --previous-apk /protected/artifacts/previous/eimir-android-test-v0.2.0-test.38.apk \
  --fresh-package \
  --canonical-previous-apk /protected/artifacts/previous/eimir-android-0.2.0-fcm.2.apk \
  --output-dir /protected/artifacts/release-39
```

`build --unsigned` is only for local validation; its embedded `validationOnly`
flag makes it ineligible for packaging. Signed builds reject dirty checkouts.
The helper overrides inherited Demo variables and legacy aliases, writes the
origin/mode/source identity before Capacitor synchronization, and uses strict
dependency verification. `package` verifies the actual APK signature, package,
version, SDK, non-debuggable status, native adapter, install permission and build
identity before producing an update marker. It does not publish anything.

For subsequent versions within the canonical package, increase `versionCode` and replace
`--initial-release` with `--previous-apk /protected/artifacts/previous.apk`.
Packaging then requires the same certificate and package and a strictly greater
version code. Only test.39 additionally uses `--fresh-package` with the verified
test.38 and canonical fcm.2 predecessors; that flag rejects every other package/version boundary. Keep the original signing material available for the entire test.

Treat a build number as consumed once any signed APK with that number has been
shared or installed, including private or unpublished candidates. A corrected APK
needs a higher code even when the earlier APK never appeared in GitHub Releases.
Different source revisions with the same installed/published code are not offered
as upgrades; [test.15](releases/android-test-0.2.0-test.15.md) corrects that earlier
Build 14 distribution collision without weakening the updater's version policy.

## Public release assets

The native catalog reads the public release feed of its update location
(`https://github.com/<UpdatePolicy.REPOSITORY>/releases.atom`), which includes
prereleases, and fetches the marker and APK through the plain
`github.com/.../releases/download/<tag>/` URLs of the same release. It never calls
`api.github.com`: anonymous API calls are limited to 60 per hour and IP address,
which a shared home network exhausts quickly and which made the update check
unreachable. The channel is public distribution metadata; partner
content remains on the authenticated eimir. installation. No account token,
Space, content, device identifier or GitHub credential enters the updater.
GitHub still receives ordinary request/network metadata. Requests are bounded,
and automatic checks run on foreground/start at most once per six hours. Manual
checks can retry immediately. A network failure or being offline is an actionable
unavailable state, never a false claim that the app is current.

Publication is an explicit separate operation. GitHub makes this repository's
published releases immutable, so the complete asset set must be assembled while
the release is still a draft:

1. Create a **draft prerelease** `android-test-vX.Y.Z-test.N` at the recorded
   source commit. Do not publish an empty release.
2. Upload the verified universal `eimir-android-test-vX.Y.Z-test.N.apk`,
   `SHA256SUMS` and bounded acceptance evidence to that draft.
3. Download the draft APK through authenticated asset access and compare its
   bytes with the verified local APK and checksum.
4. Upload **`eimir-test-update.json` last, while still a draft**. Download and
   verify its bytes, source revision and APK binding too.
5. After the required checks and release review, publish the complete draft
   atomically as a prerelease. Never try to append the marker after publication.
6. Fetch the anonymous public catalog and all assets, verify hashes and source
   identity, then perform the real A → B device acceptance below.

Do not edit/replace published bytes or weaken immutability to repair an
incomplete release. Publish a verified higher version instead. The source and
signing preparation of the early releases (from `0.2.0-test.14`) stays in the
history of the old repository; its handoff notes are not carried forward.

An incomplete release without the marker (a missing asset, HTTP 404) is ignored.
Invalid marked metadata fails closed. The highest compatible version code among the
test releases in the feed (GitHub lists the 10 most recent releases) wins; do not
bury the active test channel below 10 newer unrelated releases. No eligible marker is shown as “no test version published”, distinct
from “current”. Local package generation or an APK attachment does not establish
that the public feed has been published or that native installation works.

### Update location, asset repository and publisher repository

Three repositories are involved, and the cut-over of
[Decision 0019](decisions/0019-repository-split-and-cutover.md) (runbook step C17)
moves them at different times. Below, `O` is the repository owner. Before the
cut-over all three are the old repository `O/eimir`.

| Name | Meaning | Configured in |
| --- | --- | --- |
| Update location | Where an installed APK looks for its **next** release: feed, marker and APK URLs and the accepted feed links derive from it. | `UpdatePolicy.REPOSITORY`, the only place; it changes by one reviewed commit on this branch. The build records it as `updateRepository` in `eimir-test-build.json`. |
| Asset repository | Where a release and its APK source commit are **published**; the source commit's required checks run there too. Its marker's `asset.url` names it, because the installed predecessor compares that URL with its own update location. | Repository variable `EIMIR_ANDROID_TEST_ASSET_REPOSITORY`; the required `--asset-repository` of `scripts/android_test_release.py package` and `scripts/android_test_release_plan.py` (no default, so the scripts never assume a repository). |
| Publisher repository | Where the publishing jobs, the plan, the release notes and the `android-test-release` Environment live. | Repository variable `EIMIR_ANDROID_TEST_PUBLISHER_REPOSITORY`; the jobs run only there. |

Unset variables mean `O/eimir` (the defaults in `release-publish.yml`); a fork never runs the jobs. When the
asset repository differs from the publisher repository, the publish job needs the
Environment secret `EIMIR_ANDROID_TEST_RELEASE_TOKEN`: a fine-grained token limited
to the asset repository with **Contents: read and write** and nothing else. The job
checks that it can write there before the keystore is decoded, uses it only for the
release writes, and never prints it; the preflight never sees it. The preflight
also refuses a plan whose source commit is not a commit of the asset repository,
because the release tag targets the exact APK source (runbook decision D7).

The publishing jobs read the plan and the release notes from their own checkout
and check out the APK source from the asset repository; they read the source
commit's check runs there as well. When the two repositories differ (after the
cut-over: publisher `O/eimir-pro`, asset repository `O/eimir-core`), the required
check list is the one of `O/eimir-core`: the publisher's own contract checks and
the release evidence build do not exist on a Core commit, and the backend
integration runs as the Core-only shards. The Firebase configuration tool is a
publisher file too; the publish job keeps a copy from its own checkout before it
checks out the APK source, and `android_test_release.py` loads it only for a
signed build.

### The cut-over bridge and the first release after it

The **bridge** is the last test release before the cut-over. It is published from
`O/eimir` like any other release (variables unset), while `O/eimir` is still
public. Its plan's source commit carries exactly one extra change, the update
location in `UpdatePolicy.java`, with the real owner:

```java
public static final String REPOSITORY = "O/eimir-core";
```

Nothing else changes for it: the sideload and script tests either derive their
expected URLs from that constant or name both repositories explicitly, so they
pass unchanged with the bridge value, and the marker names the asset repository
`O/eimir`, where every installed predecessor looks. Do not make that commit earlier: every app that
installs a release built from it looks for its next update in `O/eimir-core`.

After the bridge, the old repository name stays only where the bridge itself
needs it:

- `UpdatePolicy.REPOSITORY`, until the bridge commit (then `O/eimir-core`);
- the variable defaults `'O/eimir'` of the two Android jobs in
  `.github/workflows/release-publish.yml` and their assertions in
  `tools/ci/test_release_publish_workflow.py` (publisher files; in `O/eimir-pro`
  both variables are set).

The release scripts and their tests name no repository by default.

The first release after the cut-over, `<N+1>`, is published to `O/eimir-core`, and
the publisher downloads its predecessor (the bridge) from the asset repository to
verify its signer and package contract. The bridge was published to `O/eimir`,
which becomes private. Before that, between the first push to `O/eimir-core` and
setting `O/eimir` private, copy the bridge's APK and `SHA256SUMS` verbatim into a
release of the same tag in `O/eimir-core`, without the marker:

```sh
TAG=android-test-v0.2.0-test.<N>
APK=eimir-$TAG.apk
gh release download "$TAG" --repo O/eimir --pattern "$APK" --pattern SHA256SUMS --dir bridge
(cd bridge && sha256sum --check --strict SHA256SUMS)
gh release create "$TAG" --repo O/eimir-core --draft --prerelease --latest=false \
  --target release/android-test.14-20261026 \
  --title "eimir. Android 0.2.0-test.<N> (bridge predecessor copy)" \
  --notes "Verbatim copy of the bridge APK and SHA256SUMS, kept as the predecessor of the next test release. It has no update marker, so no updater offers it."
gh release upload "$TAG" --repo O/eimir-core "bridge/$APK" bridge/SHA256SUMS
gh release download "$TAG" --repo O/eimir-core --dir bridge-check
cmp "bridge/$APK" "bridge-check/$APK" && cmp bridge/SHA256SUMS bridge-check/SHA256SUMS
gh release edit "$TAG" --repo O/eimir-core --draft=false --prerelease --latest=false
```

The publisher then finds the predecessor where it already looks, with no token
for the old repository and no change to the jobs: the downloads, the checksum
check, the pinned signer and the package and version-code contract run as for
any other release. The copy is never offered as an update: the catalog skips a
release without `eimir-test-update.json`, and its version code is not higher than
the installed bridge. Its tag targets the release branch of `O/eimir-core`, not
the bridge's source commit, which exists only in `O/eimir`; the APK's embedded
identity still names the original source, and nothing verifies a predecessor's
tag target.

A rehearsal publishes to a throwaway public asset repository by setting both
variables in the rehearsal publisher repository; it must not use the real update
location or consume a real version code.

## Native boundary and removal

Only `android/app/src/sideload/` owns transport, package inspection, cache files,
FileProvider and `REQUEST_INSTALL_PACKAGES`. Ordinary release/debug builds have
the compile-time capability disabled. The Web entry additionally requires
`VITE_EIMIR_TEST_UPDATES=true`, Android and the registered native plugin. The
ordinary Web/store build leaves it false; the route redirects to Settings when
unavailable. There is no alternate product UI, arbitrary URL/install API or
remote code/live-Web update system.

Downloads use private cache files, size/time limits, allowlisted HTTPS redirects
and SHA-256. Before each installer handoff the native code rechecks the actual
file's package, higher version code, SDK, ABI and current installed signer set.
The Android installer supplies final APK signature enforcement and confirmation.
Returning from unknown-source permission settings does not install anything;
another explicit Install action is required. Cancellation and process teardown
stop transport; the next process removes previous partial/ready files.

To stop using the updater, build ordinary `release` with
`VITE_EIMIR_TEST_UPDATES=false`. Publish a higher version code with compatible
signing if an in-place transition is intended. Verify the APK/AAB excludes the
updater class, provider and permission, and check real-device data continuity.
The isolated source set, adapter, settings destination and helper can then be
deleted without changing product data or backend schemas. A transition to Play
requires an explicit app-signing identity decision; an upload key alone does not
establish continuity.

## Verification and remaining acceptance

Automated evidence and screenshots:
[implementation evidence](product/design/references/1331/evidence/README.md).

```bash
python -m unittest discover -s scripts -p test_android_test_release.py -v
cd android
./gradlew --dependency-verification strict \
  :app:testSideloadUnitTest :app:lintSideload :app:assembleSideload :app:assembleRelease
```

These checks establish policy/parser behavior, shared-UI interactions, build
viability and exclusion boundaries. They do not replace the following:

- [ ] Deploy the persistent regular test installation with production-style
  mail delivery and registration configuration for the two testers; test real
  confirmation/recovery links, TLS, backup/restore and restart persistence.
- [ ] Install A on a real Android device; register both accounts, create/join the
  same Space and save representative everyday content.
- [ ] Publish B with the same certificate and a higher code; discover it from A,
  cancel/retry the download, grant source permission and deliberately install.
- [ ] Confirm B starts, reports its new version, and retains session, Space and
  saved content. Exercise denied permission, offline, installer cancellation,
  corruption, wrong signer, wrong package and downgrade rejection.
- [ ] Exercise screen reader, increased system text, background/rotation and
  process death on the supported Android devices.
- [ ] Prove the updater-free higher-version transition preserves the same data.

No physical-device acceptance, public test-release publication, backend
deployment or public/store readiness is claimed by this change. Unrelated
UnifiedPush #1271 device gates remain separate.
