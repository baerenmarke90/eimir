---
name: android-test-release
description: Build and publish the next eimir. Android test release (prerelease tag android-test-v0.2.0-test.N) from current main. Use when the Product Owner asks for a new Android test release, test build or test APK, in any language (for example "neues Testrelease"). The APK is built, signed and published by GitHub Actions; no local signing key is needed.
---

# Android test release

Test releases are produced by `.github/workflows/release-publish.yml` on the
release branch `release/android-test.14-20261026` (jobs
`android-test-preflight` and `android-test-publish`). Every push to that
branch runs them; the preflight reads `.github/android-test-release.json`
(validated by `scripts/android_test_release_plan.py`) and publishes when it
names a new, consistent test version. The test
signing keystore lives as a secret in the GitHub Environment
`android-test-release`; never look for, create or use a local keystore for
this flow, and never ask for signing passwords.

The release branch is also the head branch of the standing draft pull request
#1443 (its title is outdated). Every release adds commits to that PR; do not
merge, close or retitle it, and do not open a new release PR. The publishing
jobs exist only in the workflow file on the release branch, not on `main`, so a
change to the source-check gate belongs on the release branch.

The base of that PR is the helper branch `release/android-test.85-baseline`. The
browser plan reads the PR's file list, and GitHub lists at most 3000 files. Before
the integrate push, compare `git diff --name-only <baseline>...<integrate commit>`
with that limit. Above it, ask the Product Owner, fast-forward the helper branch to
the previous publish commit (never force-push), and let GitHub apply it by setting
the same base again: `gh api -X PATCH repos/baerenmarke90/eimir/pulls/1443 -f
base=release/android-test.85-baseline`. Neither the push to the base nor a new commit
on the release branch refreshes it. Then re-run only the failed browser jobs.

## Preconditions

- The Product Owner asked for the release. Publishing is outward-facing.
- The full regression is green on the `main` revision you will ship. Pushes to
  `main` start no workflows (#2096); the Nightly Regression dispatches them. If
  that revision has no green dispatched runs yet, dispatch **Nightly Regression**
  and wait for it. If it is red, report the failing checks and stop.
- `gh` is authenticated with `repo` and `workflow` scopes.

## Steps

1. **Determine N.** List releases with `gh release list` and take the highest
   `android-test-v0.2.0-test.<n>` tag; N = n + 1. Read the current
   `.github/android-test-release.json` on the release branch; its
   `versionName` must be `0.2.0-test.<n>`.
2. **Integrate main.** In a separate worktree of
   `release/android-test.14-20261026`, merge `origin/main` with the commit
   message `build(android): integrate current main for test.N`. Add
   `docs/releases/android-test-0.2.0-test.N-notes.txt` in the same commit:

   ```text
   eimir. Android 0.2.0-test.N

   - <user-facing change since test.N-1, one line each, English>

   The product changes come from main at <full main SHA>.
   Install over test.N-1 with the same de.eimir.app package, signing certificate and test server. This build uses versionCode N.
   ```

   Derive the bullets from the PRs merged into `main` since the previous
   test release's source (`git log --merges <previous main SHA>..origin/main`).
   Describe what changed for the couple; leave out tests and tooling.

   **Push the integrate commit alone and wait for its checks.** The preflight
   checks out `sourceRevision` and requires every named source check to be
   completed and successful on exactly that commit, so a plan pointing to a
   commit that never ran its own checks fails the gate. The checks run on the
   branch head, which is why the source must have been the branch head. Push
   the integrate commit on its own (never force-push), wait until all checks on
   it are completed and green (use **Re-run failed jobs** for a diagnosed
   transient failure, see `AGENTS.md`), and only then continue. If the plan was
   already pushed together with the integrate commit, add a commit that
   restores the previous plan (`build(android): hold test.<N-1> plan while
   test.N source checks run`, identical tree to the integrate commit) and use
   that commit as the source after its checks are green.
3. **Publish.** In a second commit,
   `build(android): publish verified test.N from current main`, update
   `.github/android-test-release.json` (`sourceRevision` is the integrate
   commit, or the hold commit from step 2, whose checks passed):

   ```json
   {
     "schemaVersion": 1,
     "sourceRevision": "<SHA of the integrate commit from step 2>",
     "versionName": "0.2.0-test.N",
     "versionCode": N,
     "previousVersionName": "0.2.0-test.<N-1>",
     "notesFile": "docs/releases/android-test-0.2.0-test.N-notes.txt"
   }
   ```

   Push the branch (never force-push).
4. **Verify.** Wait for the `release-publish` run on the branch and confirm:
   - the run succeeded;
   - the prerelease `android-test-v0.2.0-test.N` exists;
   - it has the assets `eimir-android-test-v0.2.0-test.N.apk`,
     `eimir-test-update.json`, `native-acceptance.md` and `SHA256SUMS`.

   Also confirm that the release tag points to the intended source commit and
   that the downloaded APK matches `SHA256SUMS`.

   If a job fails, diagnose it from its logs before any retry (see
   `AGENTS.md`, CI retry policy). A failing step "Confirm exact source and
   required checks" lists the required check names that were missing or not
   successful on the source commit. The `Changed browser specs` job is sharded
   as `Changed browser specs N/M`; the gate requires the plan check and every
   planned shard. If a check name changes on `main`, update that list on the
   release branch.
5. **Report.** Give the release link, the workflow run link, the shipped
   `main` SHA and the release notes. Device acceptance on the Product Owner's
   phone remains outstanding until they confirm it.
