"""Contract of the private repository's Pro CI and its operator runner (Decision 0019, runbook 6.1).

The operator runner (label eimir-operator-kvm) may run test code of eimir-pro only:
never in a public repository, never for a pull request from a fork, never for
a job that signs, publishes, attests or writes. GitHub-hosted is the default
and the fallback (delete the repository variable EIMIR_PRO_RUNNER).
"""

from __future__ import annotations

import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
WORKFLOW_DIR = ROOT / ".github" / "workflows"
PRO_CI = WORKFLOW_DIR / "pro-ci.yml"
ADVANCE = WORKFLOW_DIR / "core-advance.yml"
RELEASE_WORKFLOWS = ("release-candidate.yml", "release-evidence.yml", "release-publish.yml")

OPERATOR_ROUTE = (
    "${{ (vars.EIMIR_PRO_RUNNER == 'operator' &&\n"
    "           github.event.repository.private == true &&\n"
    "           (github.event_name != 'pull_request' ||\n"
    "            github.event.pull_request.head.repo.full_name == github.repository))\n"
    "          && fromJSON('[\"self-hosted\", \"linux\", \"x64\", \"eimir-operator-kvm\"]') || 'ubuntu-latest' }}"
)
# Core Advance runs on schedule and by hand only; the repository-level runner
# registration and the variable decide.
ADVANCE_ROUTE = (
    "${{ vars.EIMIR_PRO_RUNNER == 'operator' &&\n"
    "          fromJSON('[\"self-hosted\", \"linux\", \"x64\", \"eimir-operator-kvm\"]') || 'ubuntu-latest' }}"
)
WRITE_PERMISSIONS = ("contents: write", "packages: write", "id-token: write", "attestations: write", "actions: write")


def jobs(text: str) -> dict[str, str]:
    body = "\n" + text.split("\njobs:\n", 1)[1]
    parts = re.split(r"\n  ([a-z][a-z0-9-]*):\n", body)
    return dict(zip(parts[1::2], parts[2::2], strict=True))


class ProCiWorkflowTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.workflow = PRO_CI.read_text(encoding="utf-8")
        cls.jobs = jobs(cls.workflow)

    def test_triggers_are_pull_requests_main_and_by_hand(self) -> None:
        triggers = self.workflow.split("\non:\n", 1)[1].split("\npermissions:\n", 1)[0]
        self.assertEqual(
            set(re.findall(r"^  ([a-z_]+):", triggers, re.MULTILINE)),
            {"pull_request", "push", "workflow_dispatch"},
        )
        self.assertNotIn("pull_request_target", self.workflow)
        self.assertNotIn("schedule", triggers)

    def test_every_job_is_skipped_outside_the_split_repository(self) -> None:
        for name, job in self.jobs.items():
            self.assertRegex(job, r"\n    if: .*vars\.EIMIR_CORE_REPOSITORY != ''", name)

    def test_only_the_test_jobs_may_use_the_operator_runner(self) -> None:
        routed = {name for name, job in self.jobs.items() if "eimir-operator-kvm" in job}
        self.assertEqual(routed, {"pro-tests", "workflow-contracts", "secret-scan"})
        for name in routed:
            self.assertIn("    runs-on: >-\n      " + OPERATOR_ROUTE + "\n", self.jobs[name], name)
        for name in ("pin", "gate"):
            self.assertIn("    runs-on: ubuntu-latest\n", self.jobs[name], name)

    def test_the_workflow_reads_only_and_signs_nothing(self) -> None:
        self.assertIn("\npermissions:\n  contents: read\n", self.workflow)
        for forbidden in (*WRITE_PERMISSIONS, "issues: write", "pull-requests: write"):
            self.assertNotIn(forbidden, self.workflow)
        code = "\n".join(
            line for line in self.workflow.lower().splitlines() if not line.lstrip().startswith("#")
        )
        for word in ("cosign", "attest", "gh release", "docker push", "docker login", "keystore", "apksigner"):
            self.assertNotIn(word, code)
        self.assertEqual(set(re.findall(r"secrets\.([A-Z0-9_]+)", self.workflow)), {"EIMIR_CORE_READ_TOKEN"})
        self.assertEqual(
            self.workflow.count("persist-credentials: false"), self.workflow.count("uses: actions/checkout@")
        )
        for use in re.findall(r"uses: ([^\s#]+)", self.workflow):
            self.assertRegex(use, r"@[0-9a-f]{40}$")

    def test_parallel_jobs_on_one_machine_use_a_dynamic_database_port(self) -> None:
        tests = self.jobs["pro-tests"]
        self.assertIn("        ports:\n          - 5432\n", tests)
        self.assertNotIn("5432:5432", self.workflow)
        self.assertIn("localhost:${{ job.services.postgres.ports['5432'] }}/eimir_test", tests)

    def test_pro_tests_run_against_the_pinned_core(self) -> None:
        self.assertIn("scripts/test_deployment_channel.py core-pin --github-output", self.jobs["pin"])
        for name in ("pro-tests", "workflow-contracts"):
            self.assertIn("    needs: pin\n", self.jobs[name], name)
            self.assertIn("ref: ${{ needs.pin.outputs.core_revision }}", self.jobs[name], name)
        tests = self.jobs["pro-tests"]
        self.assertIn('test "$(git -C "$EIMIR_CORE_ROOT" rev-parse HEAD)" = "$CORE_REVISION"', tests)
        self.assertIn('bash "$EIMIR_CORE_ROOT/tools/ci/pro_extraction_dry_run.sh" -m ""', tests)
        self.assertNotIn("continue-on-error", self.workflow)

    def test_workflow_contracts_run_on_the_composed_official_tree(self) -> None:
        contracts = self.jobs["workflow-contracts"]
        self.assertIn("scripts/test_deployment_channel.py compose-source", contracts)
        self.assertIn('--core .eimir-core-source --core-revision "$CORE_REVISION" --target .', contracts)
        self.assertIn('echo "Core and Pro both have .github/workflows/$name" >&2', contracts)
        self.assertLess(contracts.index("compose-source"), contracts.index("test_pro_ci_workflow"))

    def test_the_gate_rejects_failed_cancelled_and_skipped_checks(self) -> None:
        gate = self.jobs["gate"]
        self.assertIn("name: Pro PR Gate", gate)
        self.assertIn("needs: [pin, pro-tests, workflow-contracts, secret-scan]", gate)
        self.assertIn("if: ${{ !cancelled() && vars.EIMIR_CORE_REPOSITORY != '' }}", gate)
        self.assertIn('all(result == "success" for result in results)', gate)
        self.assertIn("name: Pro Secret Scan", self.jobs["secret-scan"])


class OperatorRunnerScopeTest(unittest.TestCase):
    def test_release_workflows_never_name_the_operator_runner(self) -> None:
        for name in RELEASE_WORKFLOWS:
            text = (WORKFLOW_DIR / name).read_text(encoding="utf-8")
            # "self-hosted" alone also names the Self-Hosted product bundle.
            for word in ('"self-hosted"', "eimir-operator-kvm", "EIMIR_PRO_RUNNER"):
                self.assertNotIn(word, text, name)
            for runner in re.findall(r"runs-on:[^\n]*(?:\n {6,}[^\n]*)*", text):
                self.assertNotIn("self-hosted", runner, name)

    def test_writing_jobs_anywhere_run_on_github_hosted_runners(self) -> None:
        for path in sorted(WORKFLOW_DIR.glob("*.yml")):
            text = path.read_text(encoding="utf-8")
            if "\njobs:\n" not in text:
                continue
            for name, job in jobs(text).items():
                writes = any(permission in job for permission in WRITE_PERMISSIONS)
                if writes:
                    self.assertNotIn("eimir-operator-kvm", job, f"{path.name}:{name}")

    def test_core_advance_routes_only_plan_and_tests(self) -> None:
        advance = jobs(ADVANCE.read_text(encoding="utf-8"))
        for name in ("plan", "pro-tests"):
            self.assertIn("    runs-on: >-\n      " + ADVANCE_ROUTE + "\n", advance[name], name)
        self.assertIn("    runs-on: ubuntu-latest\n", advance["report"])
        self.assertNotIn("eimir-operator-kvm", advance["report"])
        self.assertIn("localhost:${{ job.services.postgres.ports['5432'] }}/eimir_test", advance["pro-tests"])


if __name__ == "__main__":
    unittest.main()
