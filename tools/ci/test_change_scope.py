#!/usr/bin/env python3
from __future__ import annotations

import fnmatch
import re
import unittest
from pathlib import Path

from change_scope import (
    FULL_CI_LABEL,
    CORE_ONLY_EXACT,
    CORE_ONLY_PREFIXES,
    HEAVY_SCOPES,
    PREFLIGHT_TOOLING_TESTS,
    SCOPES,
    SELF_VALIDATING_TOOLING_OWNERS,
    classify_paths,
    risk_paths,
    tiered_outputs,
)

ROOT = Path(__file__).resolve().parents[2]

ACCOUNT_DELETION_RECOVERY_RUNTIME_PATHS = (
    "backend/src/eimir/identity/deletion.py",
    "backend/src/eimir/identity/deletion_async.py",
    "backend/src/eimir/identity/deletion_jobs.py",
    "backend/src/eimir/identity/deletion_journal.py",
    "backend/src/eimir/identity/deletion_lifecycle.py",
    "backend/src/eimir/identity/deletion_media.py",
    "backend/src/eimir/identity/deletion_models.py",
    "backend/src/eimir/identity/deletion_reconcile.py",
    "backend/src/eimir/identity/deletion_self_service.py",
    "backend/src/eimir/authorization/retention.py",
    "backend/src/eimir/attachments/retention.py",
    "backend/src/eimir/jobs/runner.py",
)

RECOVERY_TOOLING_PATHS = (
    "scripts/self_hosted_recovery.py",
    "scripts/self_hosted_deletion_reconcile.py",
    "scripts/self_hosted_recovery_acceptance.py",
    "scripts/account_deletion_recovery_acceptance.py",
    "scripts/test_self_hosted_recovery.py",
    "scripts/test_self_hosted_deletion_reconcile.py",
    "docs/SELF-HOSTED-RECOVERY.md",
)

SELF_VALIDATING_LEAF_WORKFLOW_PATHS = (
    ".github/workflows/artifact-cleanup.yml",
    ".github/workflows/backend-encrypted.yml",
    ".github/workflows/codeql.yml",
    ".github/workflows/g2-e2e.yml",
    ".github/workflows/incident-runbooks.yml",
    ".github/workflows/reuse-review.yml",
    ".github/workflows/web-browser-qa.yml",
)


class ChangeScopeTest(unittest.TestCase):
    def assert_scope(self, paths: list[str], *, enabled: set[str]) -> None:
        expected = {scope: scope in enabled for scope in SCOPES}
        self.assertEqual(classify_paths(paths), expected)

    def test_normal_docs_do_not_enable_expensive_gates(self) -> None:
        self.assert_scope(
            [
                "README.md",
                "docs/ROADMAP.md",
                "docs/IMPLEMENTATION-STATUS.md",
                "specification/PRODUCT-SPEC.md",
            ],
            enabled=set(),
        )

    def test_self_validating_leaf_workflows_do_not_enable_core_gates(self) -> None:
        for path in SELF_VALIDATING_LEAF_WORKFLOW_PATHS:
            with self.subTest(path=path):
                self.assert_scope([path], enabled=set())

    def test_web_ui_change_does_not_enable_backend_or_container_gates(self) -> None:
        self.assert_scope(["web/src/App.tsx"], enabled=set())

    def test_capacitor_wrapper_change_does_not_enable_backend_gates(self) -> None:
        self.assert_scope(
            ["android/app/build.gradle", "android/app/src/main/AndroidManifest.xml"],
            enabled=set(),
        )
        self.assert_scope(["ios/App/App/Info.plist"], enabled=set())

    def test_public_site_only_uses_its_own_preflight(self) -> None:
        site_paths = [
            "site/index.html",
            "site/Dockerfile",
            "site/security-headers.conf",
            "docs/assets/site/preview.webp",
            "tools/site/build_main_site.py",
            "tools/ci/test_main_site.py",
        ]
        self.assert_scope(site_paths, enabled=set())
        self.assert_scope(
            [*site_paths, "backend/src/eimir/main.py"],
            enabled={
                "backend",
                "backend_integration",
                "self_hosted",
                "deployment_guard",
                "recovery",
            },
        )

    def test_backend_unit_test_only_enables_fast_backend_gate(self) -> None:
        self.assert_scope(["backend/tests/test_config.py"], enabled={"backend"})

    def test_legal_document_change_enables_only_the_fast_backend_gate(self) -> None:
        self.assert_scope(["legal/de/terms-of-use.md"], enabled={"backend"})

    def test_design_token_change_enables_only_the_fast_backend_gate(self) -> None:
        self.assert_scope(["design/tokens.json"], enabled={"backend"})
        self.assert_scope(["design/designs/classic.json"], enabled={"backend"})

    def test_web_and_design_change_skips_integration_and_container_gates(self) -> None:
        self.assert_scope(
            [
                "design/tokens.json",
                "design/designs/warm.json",
                "web/src/design/appDesigns.generated.ts",
                "docs/product/design/README.md",
            ],
            enabled={"backend"},
        )

    def test_design_change_cannot_hide_unknown_change(self) -> None:
        self.assertEqual(
            classify_paths(["design/tokens.json", "unknown/runtime.cfg"]),
            {scope: True for scope in SCOPES},
        )

    def test_backend_runtime_change_enables_postgres_integration(self) -> None:
        self.assert_scope(
            ["backend/src/eimir/memories/service.py"],
            enabled={"backend", "backend_integration"},
        )

    def test_pro_distribution_change_enables_postgres_integration(self) -> None:
        self.assert_scope(
            ["backend/pro/src/eimir_pro/__init__.py"],
            enabled={"backend", "backend_integration"},
        )

    def test_pro_distribution_packaging_enables_backend_supply_chain(self) -> None:
        self.assert_scope(
            ["backend/pro/pyproject.toml"],
            enabled={
                "backend",
                "backend_integration",
                "supply_chain",
                "supply_chain_backend",
            },
        )

    def test_admin_distribution_change_enables_postgres_integration(self) -> None:
        self.assert_scope(
            ["backend/admin/src/eimir_admin/__init__.py"],
            enabled={"backend", "backend_integration"},
        )

    def test_admin_distribution_packaging_enables_backend_supply_chain(self) -> None:
        self.assert_scope(
            ["backend/admin/pyproject.toml"],
            enabled={
                "backend",
                "backend_integration",
                "supply_chain",
                "supply_chain_backend",
            },
        )

    def test_backend_runtime_entrypoint_also_enables_deployment_gates(self) -> None:
        self.assert_scope(
            ["backend/src/eimir/main.py"],
            enabled={
                "backend",
                "backend_integration",
                "self_hosted",
                "deployment_guard",
                "recovery",
            },
        )

    def test_canonical_compose_enables_stack_and_recovery_gates(self) -> None:
        self.assert_scope(
            ["compose.yaml"],
            enabled={"self_hosted", "deployment_guard", "recovery"},
        )

    def test_environment_profiles_enable_expected_deployment_gates(self) -> None:
        self.assert_scope(
            ["deploy/cloud-managed.env.example"],
            enabled={"deployment_guard", "recovery"},
        )
        self.assert_scope(
            ["deploy/persistent-development.env.example"],
            enabled={"self_hosted", "deployment_guard", "recovery"},
        )

    def test_web_dockerfile_enables_only_web_supply_chain_surface(self) -> None:
        self.assert_scope(
            ["web/Dockerfile"],
            enabled={
                "self_hosted",
                "supply_chain",
                "supply_chain_web",
                "deployment_guard",
            },
        )

    def test_backend_dockerfile_enables_only_backend_supply_chain_surface(self) -> None:
        self.assert_scope(
            ["backend/Dockerfile"],
            enabled={
                "backend",
                "self_hosted",
                "supply_chain",
                "supply_chain_backend",
                "deployment_guard",
            },
        )

    def test_backend_dependency_change_runs_backend_integration_and_supply_chain(self) -> None:
        self.assert_scope(
            ["backend/uv.lock"],
            enabled={
                "backend",
                "backend_integration",
                "supply_chain",
                "supply_chain_backend",
            },
        )

    def test_mixed_supply_chain_change_runs_both_surfaces(self) -> None:
        self.assert_scope(
            ["backend/uv.lock", "web/Dockerfile"],
            enabled={
                "backend",
                "backend_integration",
                "self_hosted",
                "supply_chain",
                "supply_chain_backend",
                "supply_chain_web",
                "deployment_guard",
            },
        )

    def test_dependabot_configuration_keeps_both_supply_chain_surfaces(self) -> None:
        self.assert_scope(
            [".github/dependabot.yml"],
            enabled={"supply_chain", "supply_chain_backend", "supply_chain_web"},
        )

    def test_openapi_contract_enables_generated_client_check(self) -> None:
        self.assert_scope(["backend/openapi.json"], enabled={"backend", "api_clients"})

    def test_openapi_generator_only_enables_client_check(self) -> None:
        self.assert_scope(["tools/openapi/generate.sh"], enabled={"api_clients"})

    def test_dependency_inventory_only_enables_backend_supply_chain(self) -> None:
        self.assert_scope(
            ["docs/DEPENDENCIES.md"],
            enabled={"supply_chain", "supply_chain_backend"},
        )

    def test_supply_chain_union_matches_internal_subscopes(self) -> None:
        for paths in (
            ["backend/uv.lock"],
            ["web/Dockerfile"],
            ["backend/uv.lock", "web/Dockerfile"],
            [".github/dependabot.yml"],
            ["docs/ROADMAP.md"],
            ["future-build-system/config.toml"],
        ):
            with self.subTest(paths=paths):
                result = classify_paths(paths)
                self.assertEqual(
                    result["supply_chain"],
                    result["supply_chain_backend"] or result["supply_chain_web"],
                )

    def test_self_hosting_contract_enables_stack_deployment_and_recovery(self) -> None:
        for path in ("docs/SELF-HOSTING.md", "docs/ARCANE.md"):
            with self.subTest(path=path):
                self.assert_scope(
                    [path],
                    enabled={"self_hosted", "deployment_guard", "recovery"},
                )

    def test_migration_runs_backend_integration_and_recovery(self) -> None:
        self.assert_scope(
            ["backend/alembic/versions/0042_example.py"],
            enabled={"backend", "backend_integration", "recovery"},
        )

    def test_recovery_tooling_only_enables_recovery_gate(self) -> None:
        for path in RECOVERY_TOOLING_PATHS:
            with self.subTest(path=path):
                self.assert_scope([path], enabled={"recovery"})

    def test_complete_account_deletion_recovery_runtime_enables_recovery(self) -> None:
        for path in ACCOUNT_DELETION_RECOVERY_RUNTIME_PATHS:
            with self.subTest(path=path):
                self.assert_scope(
                    [path],
                    enabled={"backend", "backend_integration", "recovery"},
                )

    def test_future_account_deletion_recovery_module_fails_closed_to_recovery(self) -> None:
        self.assert_scope(
            ["backend/src/eimir/identity/deletion_future_authority.py"],
            enabled={"backend", "backend_integration", "recovery"},
        )

    def test_unrelated_identity_runtime_does_not_enable_recovery(self) -> None:
        self.assert_scope(
            ["backend/src/eimir/identity/preferences.py"],
            enabled={"backend", "backend_integration"},
        )

    def test_unrelated_attachment_runtime_does_not_enable_recovery(self) -> None:
        self.assert_scope(
            ["backend/src/eimir/attachments/service.py"],
            enabled={"backend", "backend_integration"},
        )

    def test_ordinary_deployment_documentation_does_not_enable_recovery(self) -> None:
        self.assert_scope(["docs/m6/DEPLOYMENT-RELEASE.md"], enabled=set())

    def test_filter_changes_fail_closed(self) -> None:
        self.assertTrue(all(classify_paths(["tools/ci/change_scope.py"]).values()))

    def test_preflight_tools_do_not_enable_unrelated_runtime_gates(self) -> None:
        for path in PREFLIGHT_TOOLING_TESTS:
            with self.subTest(path=path):
                self.assert_scope([path], enabled=set())

    def test_preflight_tools_are_tested_before_scope_selection(self) -> None:
        workflow = (ROOT / ".github/workflows/ci.yml").read_text(encoding="utf-8")
        preflight = workflow.split("\n  changes:\n", 1)[1].split("\n  backend:\n", 1)[0]
        before_selection = preflight.split("      - name: Determine relevant change scopes", 1)[0]
        self.assertNotIn("    if:", preflight)
        self.assertNotIn("        if:", before_selection)
        for path, test in PREFLIGHT_TOOLING_TESTS.items():
            with self.subTest(path=path):
                self.assertTrue((ROOT / path).is_file(), "stale preflight entry")
                self.assertTrue((ROOT / test).is_file(), "missing owner test")
                self.assertIn(f"python3 {test}", before_selection)

    def test_preflight_tools_preserve_mixed_diff_safety(self) -> None:
        tools = list(PREFLIGHT_TOOLING_TESTS)
        self.assert_scope(
            [*tools, "backend/src/eimir/memories/service.py"],
            enabled={"backend", "backend_integration"},
        )
        self.assert_scope(
            [*tools, "compose.yaml"],
            enabled={"self_hosted", "deployment_guard", "recovery"},
        )
        for path in (
            "tools/ci/change_scope.py",
            "tools/ci/test_change_scope.py",
            "tools/ci/future.py",
        ):
            with self.subTest(path=path):
                self.assertTrue(all(classify_paths([*tools, path]).values()))

    def test_ci_workflow_changes_fail_closed(self) -> None:
        self.assertTrue(all(classify_paths([".github/workflows/ci.yml"]).values()))

    def test_owned_self_hosted_workflows_keep_specific_gates(self) -> None:
        self.assert_scope(
            [".github/workflows/self-hosted-deployment-guard.yml"],
            enabled={"deployment_guard"},
        )
        self.assert_scope(
            [".github/workflows/self-hosted-recovery.yml"],
            enabled={"recovery"},
        )

    def test_non_allowlisted_workflow_changes_stay_fail_closed(self) -> None:
        for path in (
            ".github/workflows/runtime-environment-drift-guard.yml",
            ".github/workflows/future.yml",
        ):
            with self.subTest(path=path):
                self.assertTrue(all(classify_paths([path]).values()))

    @staticmethod
    def pull_request_paths(workflow: str) -> list[str]:
        text = (ROOT / workflow).read_text(encoding="utf-8")
        block = text.split("  pull_request:\n    paths:\n", 1)[1].split("\n  workflow_dispatch:", 1)[0]
        return re.findall(r"""^      - ["']([^"']+)["']$""", block, re.MULTILINE)

    def test_self_validating_tooling_does_not_enable_core_gates(self) -> None:
        for path in SELF_VALIDATING_TOOLING_OWNERS:
            with self.subTest(path=path):
                self.assert_scope([path], enabled=set())
        self.assert_scope(list(SELF_VALIDATING_TOOLING_OWNERS), enabled=set())
        self.assert_scope(
            [*SELF_VALIDATING_TOOLING_OWNERS, "docs/m6/IMMUTABLE-RELEASES.md"],
            enabled=set(),
        )

    def test_self_validating_tooling_is_actually_validated_by_its_owner(self) -> None:
        # Skipping the core gates is only safe while a pull request touching these
        # files still triggers the owning workflow, which runs their tests.
        for path, owner in SELF_VALIDATING_TOOLING_OWNERS.items():
            with self.subTest(path=path, owner=owner):
                self.assertTrue((ROOT / path).is_file(), "stale allowlist entry")
                self.assertTrue(
                    owner in SELF_VALIDATING_TOOLING_OWNERS
                    and SELF_VALIDATING_TOOLING_OWNERS[owner] == owner,
                    "owner must be an allowlisted workflow that owns itself",
                )
                patterns = self.pull_request_paths(owner)
                self.assertTrue(
                    any(fnmatch.fnmatchcase(path, pattern) for pattern in patterns),
                    "not covered by the owner's pull_request.paths",
                )
                if Path(path).name.startswith("test_"):
                    workflow = (ROOT / owner).read_text(encoding="utf-8")
                    self.assertIn(f"python3 {path}", workflow, "test is not run by its owner")

    def test_self_validating_tooling_keeps_other_scopes_in_mixed_prs(self) -> None:
        # The Android launcher tooling is self-validating in both repositories of the
        # split (Decision 0019); the release pipeline exists only in the private one.
        self.assert_scope(
            [".github/workflows/android-launcher-icons.yml", "backend/tests/test_config.py"],
            enabled={"backend"},
        )
        self.assert_scope(
            ["scripts/android_launcher_identity.py", "backend/alembic/versions/0001_x.py"],
            enabled={"backend", "backend_integration", "recovery"},
        )

    def test_self_validating_tooling_cannot_hide_unknown_or_ci_changes(self) -> None:
        for other in ("future-build-system/config.toml", "tools/ci/change_scope.py"):
            with self.subTest(other=other):
                result = classify_paths(["scripts/android_launcher_identity.py", other])
                self.assertTrue(all(result.values()))

    def test_files_shared_with_other_consumers_stay_fail_closed(self) -> None:
        # release_manifest.py is also used by release-candidate.yml and the
        # project-identity scan; the manifest test is run by both workflows.
        # android_test_release.py is not referenced or tested by any workflow.
        for path in (
            "scripts/release_manifest.py",
            "scripts/android_test_release.py",
            "tools/ci/test_release_manifest.py",
            ".github/workflows/release-candidate.yml",
            "scripts/self_hosted_release.py",
            "tools/ci/test_change_scope.py",
        ):
            with self.subTest(path=path):
                self.assertTrue(all(classify_paths([path]).values()))

    def test_unknown_path_fails_closed(self) -> None:
        self.assertTrue(all(classify_paths(["future-build-system/config.toml"]).values()))

    def test_mixed_pr_combines_relevant_scopes(self) -> None:
        self.assert_scope(
            ["docs/ROADMAP.md", "web/src/App.tsx", "backend/tests/test_config.py"],
            enabled={"backend"},
        )

    def test_mixed_leaf_workflow_and_backend_change_keeps_backend_scope(self) -> None:
        self.assert_scope(
            [".github/workflows/codeql.yml", "backend/tests/test_config.py"],
            enabled={"backend"},
        )

    def test_mixed_pr_cannot_hide_unknown_change_with_docs(self) -> None:
        result = classify_paths(["docs/ROADMAP.md", "future-build-system/config.toml"])
        self.assertTrue(all(result.values()))


class PullRequestTierTest(unittest.TestCase):
    """Cheap/full pull-request tiers from #2096."""

    def heavy(self, outputs: dict[str, str]) -> set[str]:
        return {scope for scope in HEAVY_SCOPES if outputs[scope] == "true"}

    def test_push_schedule_and_dispatch_keep_every_selected_gate(self) -> None:
        outputs = tiered_outputs(["backend/src/eimir/memories/service.py"], pull_request=False)
        self.assertEqual(outputs["tier"], "full")
        self.assertIn("backend_integration", self.heavy(outputs))

    def test_ordinary_backend_pull_request_runs_only_cheap_gates(self) -> None:
        outputs = tiered_outputs(["backend/src/eimir/memories/service.py"], pull_request=True)
        self.assertEqual(outputs["tier"], "cheap")
        self.assertEqual(outputs["backend"], "true")
        self.assertEqual(self.heavy(outputs), set())
        self.assertEqual(outputs["label_required"], "false")

    def test_label_selects_the_full_tier(self) -> None:
        outputs = tiered_outputs(
            ["backend/src/eimir/memories/service.py"],
            pull_request=True,
            labels=[FULL_CI_LABEL, "enhancement"],
        )
        self.assertEqual(outputs["tier"], "full")
        self.assertEqual(self.heavy(outputs), {"backend_integration"})

    def test_core_only_suite_skips_ordinary_full_pull_requests(self) -> None:
        path = "backend/src/eimir/memories/service.py"
        outputs = tiered_outputs([path], pull_request=True, labels=[FULL_CI_LABEL])
        self.assertEqual(outputs["backend_integration"], "true")
        self.assertEqual(outputs["backend_core_only"], "false")

    def test_core_only_suite_always_runs_nightly_and_on_release_branches(self) -> None:
        path = "backend/src/eimir/memories/service.py"
        self.assertEqual(tiered_outputs([path], pull_request=False)["backend_core_only"], "true")
        outputs = tiered_outputs([path], pull_request=True, draft=True, head_ref="release/example")
        self.assertEqual(outputs["backend_core_only"], "true")
        ci = (ROOT / ".github/workflows/ci.yml").read_text(encoding="utf-8")
        enable_all = ci.split("enable_all() {", 1)[1].split("done", 1)[0]
        self.assertIn(" backend_core_only ", enable_all)

    def test_core_only_suite_runs_for_the_seam_in_the_full_tier_only(self) -> None:
        paths = [prefix + "example.py" for prefix in CORE_ONLY_PREFIXES] + list(CORE_ONLY_EXACT)
        for path in paths + ["unknown-surface/example.txt"]:
            with self.subTest(path=path):
                changed = [path, "backend/src/eimir/memories/service.py"]
                outputs = tiered_outputs(changed, pull_request=True, labels=[FULL_CI_LABEL])
                self.assertEqual(outputs["backend_core_only"], "true")
                draft = tiered_outputs(changed, pull_request=True, draft=True)
                self.assertEqual(draft["backend_core_only"], "false")

    def test_core_only_paths_exist(self) -> None:
        for path in CORE_ONLY_EXACT:
            self.assertTrue((ROOT / path).is_file(), path)

    def test_migration_is_a_risk_path_and_runs_full_automatically(self) -> None:
        outputs = tiered_outputs(["backend/alembic/versions/0100_example.py"], pull_request=True)
        self.assertEqual(outputs["tier"], "full")
        self.assertEqual(self.heavy(outputs), {"backend_integration", "recovery"})

    def test_operator_plugin_migration_is_a_risk_path_and_runs_full_automatically(self) -> None:
        path = "backend/admin/src/eimir_admin/alembic/versions/0002_example.py"
        self.assertEqual(risk_paths([path]), [path])
        outputs = tiered_outputs([path], pull_request=True)
        self.assertEqual(outputs["tier"], "full")
        self.assertIn("backend_integration", self.heavy(outputs))

    def test_auth_and_compose_are_risk_paths(self) -> None:
        for path in (
            "backend/src/eimir/auth/session.py",
            "backend/src/eimir/authorization/policy.py",
            "compose.yaml",
            "deploy/cloud-managed.env.example",
            "scripts/self_hosted_release.py",
        ):
            with self.subTest(path=path):
                self.assertEqual(tiered_outputs([path], pull_request=True)["tier"], "full")

    def test_core_export_tooling_runs_its_backend_gates_in_the_full_tier(self) -> None:
        for path in ("tools/cutover/core-allowlist.toml", "tools/cutover/core_export.py"):
            with self.subTest(path=path):
                scopes = classify_paths([path])
                self.assertEqual({scope for scope, on in scopes.items() if on}, {"backend_integration"})
                self.assertEqual(risk_paths([path]), [path])
                outputs = tiered_outputs([path], pull_request=True)
                self.assertEqual(outputs["tier"], "full")
                self.assertEqual(self.heavy(outputs), {"backend_integration"})

    def test_unknown_path_fails_closed_into_the_full_tier(self) -> None:
        outputs = tiered_outputs(["future-build-system/config.toml"], pull_request=True)
        self.assertEqual(outputs["tier"], "full")
        self.assertEqual(self.heavy(outputs), set(HEAVY_SCOPES))

    def test_draft_stays_cheap_even_with_risk_paths_or_label(self) -> None:
        outputs = tiered_outputs(
            ["backend/alembic/versions/0100_example.py", ".github/workflows/codeql.yml"],
            pull_request=True,
            draft=True,
            labels=[FULL_CI_LABEL],
        )
        self.assertEqual(outputs["tier"], "cheap")
        self.assertEqual(self.heavy(outputs), set())
        self.assertEqual(outputs["label_required"], "false")

    def test_supply_chain_builds_follow_the_tier(self) -> None:
        cheap = tiered_outputs(["backend/uv.lock"], pull_request=True)
        self.assertEqual(cheap["supply_chain"], "true")
        self.assertEqual(cheap["supply_chain_backend"], "true")
        self.assertEqual(cheap["supply_chain_backend_build"], "false")
        full = tiered_outputs(["backend/uv.lock"], pull_request=True, labels=[FULL_CI_LABEL])
        self.assertEqual(full["supply_chain_backend_build"], "true")
        self.assertEqual(full["supply_chain_web_build"], "false")

    def test_label_gated_workflow_change_requires_the_label(self) -> None:
        for path in (".github/workflows/web-browser-qa.yml", ".github/workflows/ios-native.yml", ".github/actions/attest-release-artifact/action.yml"):
            with self.subTest(path=path):
                self.assertEqual(tiered_outputs([path], pull_request=True)["label_required"], "true")
                self.assertEqual(
                    tiered_outputs([path], pull_request=True, labels=[FULL_CI_LABEL])["label_required"],
                    "false",
                )

    def test_label_gated_workflows_match_their_job_conditions(self) -> None:
        from change_scope import LABEL_GATED_WORKFLOW_EXACT

        for workflow in LABEL_GATED_WORKFLOW_EXACT:
            with self.subTest(workflow=workflow):
                text = (ROOT / workflow).read_text(encoding="utf-8")
                self.assertIn(f"'{FULL_CI_LABEL}'", text)
                self.assertIn("github.event.pull_request.draft == false", text)
                self.assertIn("labeled", text)

    def test_tooling_owned_by_a_label_gated_workflow_requires_the_label(self) -> None:
        outputs = tiered_outputs(["scripts/test_android_launcher_identity.py"], pull_request=True)
        self.assertEqual(outputs["label_required"], "true")
        outputs = tiered_outputs(["tools/ci/test_release_publish_workflow.py"], pull_request=True)
        self.assertEqual(outputs["label_required"], "false")

    def test_push_to_a_ready_labelled_pull_request_runs_the_full_tier(self) -> None:
        # The tier follows the state at each event; a push needs no draft/ready toggle.
        path = "backend/src/eimir/memories/service.py"
        outputs = tiered_outputs([path], pull_request=True, labels=[FULL_CI_LABEL])
        self.assertEqual(outputs["tier"], "full")
        self.assertEqual(self.heavy(outputs), {"backend_integration"})
        self.assertNotIn("full_pending", outputs)
        # Drafts and unlabelled pull requests without a risk path stay cheap.
        for state in ({"draft": True, "labels": [FULL_CI_LABEL]}, {"labels": []}):
            with self.subTest(state=state):
                outputs = tiered_outputs([path], pull_request=True, **state)
                self.assertEqual(outputs["tier"], "cheap")
                self.assertEqual(self.heavy(outputs), set())

    def test_ci_classifies_every_pull_request_event_the_same_way(self) -> None:
        ci = (ROOT / ".github/workflows/ci.yml").read_text(encoding="utf-8")
        self.assertNotIn("PUSHED_WHILE_READY", ci)
        self.assertNotIn("full_pending", ci)
        self.assertNotIn("pushed-while-ready", (ROOT / "tools/ci/change_scope.py").read_text(encoding="utf-8"))
        self.assertIn("types: [opened, synchronize, reopened, ready_for_review]", ci)

    def test_required_aggregates_do_not_fail_in_a_superseded_run(self) -> None:
        # always() runs an aggregate even after concurrency cancelled its run, so
        # the superseded run reported a failed required context. !cancelled() still
        # runs it after failed, timed-out or skipped needs, which it rejects.
        ci = (ROOT / ".github/workflows/ci.yml").read_text(encoding="utf-8")
        self.assertIn("cancel-in-progress: true", ci.split("\njobs:\n", 1)[0])
        for name in (
            "Backend Integration",
            "Backend Core-only",
            "Install, upgrade, rollback and Demo rehearsal",
            "Network and Port Guard",
            "Backup, Restore, and Upgrade",
        ):
            with self.subTest(name=name):
                job = ci.split(f"    name: {name}\n", 1)[1].split("\n    runs-on:", 1)[0]
                condition = job.split("    if:", 1)[1]
                self.assertIn("!cancelled()", condition)
                self.assertNotIn("always()", condition)
        job = ci.split("    name: Backend Integration\n", 1)[1].split("\n  backend_core_only_shards:", 1)[0]
        self.assertLess(job.index('"$CHANGE_RESULT" != "success"'), job.index('"$INTEGRATION_REQUIRED" != "true"'))
        self.assertIn('"$SHARDS_RESULT" != "success"', job)
        qa = (ROOT / ".github/workflows/web-browser-qa.yml").read_text(encoding="utf-8")
        browser = qa.split("\n  browser:\n", 1)[1].split("\n    needs:", 1)[0]
        self.assertIn("!cancelled()", browser)
        self.assertNotIn("always()", browser)

    def test_label_gated_jobs_start_on_every_ready_event(self) -> None:
        from change_scope import LABEL_GATED_WORKFLOW_EXACT

        for workflow in LABEL_GATED_WORKFLOW_EXACT:
            with self.subTest(workflow=workflow):
                text = (ROOT / workflow).read_text(encoding="utf-8")
                self.assertNotIn("github.event.action != 'synchronize'", text)
                self.assertIn("github.event.pull_request.draft == false", text)
                self.assertIn("ready_for_review", text)
                self.assertIn("synchronize", text)

    def test_release_branch_draft_always_runs_the_full_tier(self) -> None:
        outputs = tiered_outputs(
            ["backend/src/eimir/memories/service.py", ".github/workflows/web-browser-qa.yml"],
            pull_request=True,
            draft=True,
            head_ref="release/android-test.14-20261026",
        )
        self.assertEqual(outputs["tier"], "full")
        self.assertEqual(self.heavy(outputs), {"backend_integration"})
        self.assertEqual(outputs["label_required"], "false")

    def test_label_gated_workflows_admit_release_branches(self) -> None:
        from change_scope import LABEL_GATED_WORKFLOW_EXACT

        for workflow in LABEL_GATED_WORKFLOW_EXACT:
            with self.subTest(workflow=workflow):
                text = (ROOT / workflow).read_text(encoding="utf-8")
                self.assertIn("startsWith(github.head_ref, 'release/')", text)

    def test_web_gate_follows_web_inputs_and_fails_closed(self) -> None:
        for path in (
            "web/src/client/App.tsx",
            "android/app/build.gradle",
            "design/tokens.json",
            "design/designs/verbunden.json",
            "legal/terms.md",
        ):
            with self.subTest(path=path):
                self.assertEqual(tiered_outputs([path], pull_request=True)["web"], "true")
        for path in ("backend/src/eimir/memories/service.py", "docs/ROADMAP.md", "design/brand/logo.svg"):
            with self.subTest(path=path):
                self.assertEqual(tiered_outputs([path], pull_request=True)["web"], "false")
        self.assertEqual(tiered_outputs([".github/workflows/ci.yml"], pull_request=True)["web"], "true")
        self.assertEqual(tiered_outputs(["future-build-system/x.toml"], pull_request=True)["web"], "true")

    def test_web_gate_is_a_ci_job_with_the_required_name(self) -> None:
        workflow = (ROOT / ".github/workflows/ci.yml").read_text(encoding="utf-8")
        job = workflow.split("\n  web:\n", 1)[1].split("\n  backend_integration_shards:\n", 1)[0]
        self.assertIn("    name: Web Reference Flow\n", job)
        self.assertIn("    if: needs.changes.outputs.web == 'true'\n", job)
        self.assertFalse((ROOT / ".github/workflows/web-s8.yml").exists())

    def test_docs_only_pull_request_is_cheap_without_heavy_work(self) -> None:
        outputs = tiered_outputs(["docs/ROADMAP.md"], pull_request=True)
        self.assertEqual(outputs["tier"], "cheap")
        self.assertTrue(all(value in {"false", "cheap"} or key == "tier_reason" for key, value in outputs.items()))


if __name__ == "__main__":
    unittest.main()

