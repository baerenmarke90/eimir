#!/usr/bin/env python3
"""Build and verify the opt-in Android test channel without a release workflow.

The persistent test API is provisioned separately. Never publish the final
update marker until its verified APK is uploaded successfully.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import zipfile
from pathlib import Path

from android_test_release_plan import (
    CERTIFICATE, FIREBASE_PROJECT, LEGACY_CERTIFICATE, LEGACY_PACKAGE, PACKAGE, download_url,
    validate_repository,
)

ROOT = Path(__file__).resolve().parents[1]
TEST_ORIGIN = "https://app.eimir.de"
PACKAGE_NAME = PACKAGE
MARKER = "eimir-test-update.json"
BUILD_IDENTITY = "eimir-test-build.json"
VERSION = re.compile(r"[0-9]+\.[0-9]+\.[0-9]+-test\.[1-9][0-9]*\Z")
MAX_APK_BYTES = 256 * 1024 * 1024
# The updater's single update-location constant; the build records it in the APK identity.
UPDATE_POLICY = ROOT / "android/app/src/sideload/java/de/eimir/app/updates/UpdatePolicy.java"
UPDATE_REPOSITORY = re.compile(
    r'^\s*public static final String REPOSITORY = "([^"]*)";\r?$', re.MULTILINE
)


def run(*args: str, cwd: Path = ROOT, env: dict[str, str] | None = None) -> str:
    return subprocess.check_output(args, cwd=cwd, env=env, text=True)


def test_environment(inherited: dict[str, str]) -> dict[str, str]:
    """Pin the real test API origin and keep Demo entry and its timers off explicitly."""
    env = inherited.copy()
    env.update(
        VITE_EIMIR_API_BASE_URL=TEST_ORIGIN,
        VITE_EIMIR_DEMO_MODE="false",
        VITE_EIMIR_DEMO_RESET_TIMER="false",
        VITE_EIMIR_DEMO_URL="",
        VITE_EIMIR_TEST_UPDATES="true",
        # Explicit canonical values also shadow these historical aliases.
        VITE_SBS_DEMO_MODE="false",
        VITE_SBS_DEMO_RESET_TIMER="false",
        VITE_SBS_DEMO_URL="",
    )
    return env


def update_repository(source: Path = UPDATE_POLICY) -> str:
    """Return the update location compiled into the sideload updater."""
    found = UPDATE_REPOSITORY.findall(source.read_text(encoding="utf-8"))
    if len(found) != 1:
        raise ValueError("UpdatePolicy must declare exactly one REPOSITORY update location")
    return validate_repository(found[0])


def validate_identity(value: dict) -> None:
    validate_repository(value.get("updateRepository"))
    if (
        value.get("channel") != "android-test"
        or value.get("apiOrigin") != TEST_ORIGIN
        or value.get("demoMode") is not False
        or value.get("demoResetTimer") is not False
        or value.get("testUpdates") is not True
        or value.get("firebaseProjectId") != FIREBASE_PROJECT
        or value.get("dirty") is not False
        or value.get("validationOnly") is not False
        or not re.fullmatch(r"[0-9a-f]{40}", str(value.get("sourceRevision", "")))
        or not VERSION.fullmatch(str(value.get("versionName", "")))
        or type(value.get("versionCode")) is not int
        or not 0 < value["versionCode"] <= 2_100_000_000
    ):
        raise ValueError("Invalid, dirty or non-test APK build identity")


def parse_badging(value: str) -> dict:
    package = re.search(
        r"^package: name='([^']+)' versionCode='([0-9]+)' versionName='([^']+)'",
        value,
        re.MULTILINE,
    )
    sdk = re.search(r"^sdkVersion:'([0-9]+)'", value, re.MULTILINE)
    if not package or not sdk or "application-debuggable" in value:
        raise ValueError("Missing release APK identity or debuggable APK")
    return {
        "packageName": package[1],
        "versionCode": int(package[2]),
        "versionName": package[3],
        "minSdk": int(sdk[1]),
    }


def validate_upgrade(current: dict, previous: dict, fresh_package: bool = False) -> None:
    if fresh_package:
        if not (
            current["packageName"] == PACKAGE_NAME
            and current["versionCode"] == 39
            and current.get("versionName") == "0.2.0-test.39"
            and previous["packageName"] == LEGACY_PACKAGE
            and previous["versionCode"] == 38
            and previous.get("versionName") == "0.2.0-test.38"
        ):
            raise ValueError("Only the approved test.38 to test.39 fresh-package boundary is allowed")
        return
    if (
        current["packageName"] != PACKAGE_NAME
        or previous["packageName"] != PACKAGE_NAME
        or current["versionCode"] <= previous["versionCode"]
    ):
        raise ValueError(
            "A test update must preserve the package and increase versionCode"
        )


def sdk_tool(name: str) -> str:
    sdk = os.environ.get("ANDROID_HOME") or os.environ.get("ANDROID_SDK_ROOT")
    if not sdk:
        raise ValueError("ANDROID_HOME or ANDROID_SDK_ROOT is required")
    directories = list((Path(sdk) / "build-tools").glob("*"))
    directories.sort(
        key=lambda p: tuple(int(part) for part in re.findall(r"\d+", p.name)),
        reverse=True,
    )
    for directory in directories:
        candidate = directory / name
        if candidate.is_file():
            return str(candidate)
    raise ValueError(f"Android SDK tool is missing: {name}")


def verify_signer(apk: Path, expected: str) -> None:
    """Verify actual APK signing bytes against one pinned public certificate."""
    if not re.fullmatch("[0-9a-f]{64}", expected):
        raise ValueError("Invalid expected signing identity")
    verification = run(sdk_tool("apksigner"), "verify", "--verbose", "--print-certs", str(apk))
    certificates = re.findall(
        r"^Signer #[0-9]+ certificate SHA-256 digest: ([0-9a-fA-F]{64})$",
        verification, re.MULTILINE,
    )
    if [value.lower() for value in certificates] != [expected]:
        raise ValueError("Verified APK signer differs from the pinned eimir signing identity")


def build(args: argparse.Namespace) -> None:
    if (
        not VERSION.fullmatch(args.version_name)
        or not 0 < args.version_code <= 2_100_000_000
    ):
        raise ValueError("Use a positive versionCode and X.Y.Z-test.N versionName")
    dirty = bool(run("git", "status", "--porcelain").strip())
    if dirty and not args.unsigned:
        raise ValueError("Signed test builds require a clean, committed checkout")
    env = test_environment(dict(os.environ))
    firebase_project = env.get("ANDROID_FIREBASE_PROJECT_ID", "").strip()
    if not args.unsigned and firebase_project != FIREBASE_PROJECT:
        raise ValueError("Canonical signed test builds require the existing eimir Firebase project")
    if not args.unsigned:
        # A publisher file (in eimir-pro after the cut-over): only a signed build needs it, so the
        # APK source's own tests and unsigned validation builds run without it.
        from android_firebase_configuration import validate_configuration

        validate_configuration(firebase_project, (ROOT / "android/app/google-services.json").read_text())
    if not args.unsigned and not env.get("EIMIR_RELEASE_KEYSTORE"):
        raise ValueError(
            "Supply the durable eimir. signing environment; never use an ephemeral/debug key"
        )
    revision = run("git", "rev-parse", "HEAD").strip()
    subprocess.run(
        ["npm", "run", "cap:build:web"], cwd=ROOT / "web", env=env, check=True
    )
    identity = {
        "channel": "android-test",
        "sourceRevision": revision,
        "dirty": dirty,
        "validationOnly": args.unsigned,
        "versionName": args.version_name,
        "versionCode": args.version_code,
        "apiOrigin": TEST_ORIGIN,
        "demoMode": False,
        "demoResetTimer": False,
        "testUpdates": True,
        "firebaseProjectId": firebase_project,
        "updateRepository": update_repository(),
    }
    (ROOT / "web/dist" / BUILD_IDENTITY).write_text(
        json.dumps(identity, indent=2) + "\n"
    )
    subprocess.run(["npm", "run", "cap:sync"], cwd=ROOT / "web", env=env, check=True)
    subprocess.run(
        [
            str(ROOT / "android/gradlew"),
            "--dependency-verification",
            "strict",
            f"-PeimirVersionCode={args.version_code}",
            f"-PeimirVersionName={args.version_name}",
            f"-PeimirSourceRevision={revision}",
            ":app:clean",
            ":app:assembleSideload",
            f"-PeimirUnsignedTestBuild={'true' if args.unsigned else 'false'}",
        ],
        cwd=ROOT / "android",
        env=env,
        check=True,
    )
    artifact = (
        ROOT
        / "android/app/build/outputs/apk/sideload"
        / ("app-sideload-unsigned.apk" if args.unsigned else "app-sideload.apk")
    )
    if not artifact.is_file():
        raise ValueError("Expected universal sideload APK is missing")
    args.output_dir.mkdir(parents=True, exist_ok=True)
    destination = args.output_dir / (
        f"eimir-android-test-v{args.version_name}"
        + ("-unsigned" if args.unsigned else "")
        + ".apk"
    )
    if destination.exists():
        raise ValueError("Refusing to overwrite an existing test artifact")
    shutil.copyfile(artifact, destination)
    print(destination)


def update_manifest(identity: dict, notes: str, *, size: int, sha256: str,
                    asset_repository: str) -> dict:
    """Build the release marker that installed updaters read."""
    tag = "android-test-v" + identity["versionName"]
    name = "eimir-" + tag + ".apk"
    return {
        "schemaVersion": 1,
        "channel": "android-test",
        "packageName": PACKAGE_NAME,
        "versionName": identity["versionName"],
        "versionCode": identity["versionCode"],
        "minSdk": 26,
        "sourceRevision": identity["sourceRevision"],
        "releaseNotes": notes,
        "asset": {
            "name": name,
            "size": size,
            "sha256": sha256,
            # The predecessor that reads this marker checks the URL against its own update
            # location, so it names the repository this release is published to, which can
            # differ from the update location compiled into the new APK (the cut-over bridge).
            "url": f"{download_url(asset_repository)}/{tag}/{name}",
        },
    }


def package(args: argparse.Namespace) -> None:
    apk = args.apk.resolve()
    if not 0 < apk.stat().st_size <= MAX_APK_BYTES:
        raise ValueError("APK size is out of bounds")
    expected = args.certificate_sha256.lower()
    if expected != CERTIFICATE:
        raise ValueError("Canonical packages require the existing independent eimir signing identity")
    verify_signer(apk, expected)
    with zipfile.ZipFile(apk) as archive:
        if archive.getinfo("assets/public/" + BUILD_IDENTITY).file_size > 8192:
            raise ValueError("APK build identity is too large")
        identity = json.loads(archive.read("assets/public/" + BUILD_IDENTITY))
        validate_identity(identity)
        if not any(
            name.startswith("classes")
            and name.endswith(".dex")
            and b"de/eimir/app/updates/AppUpdatesPlugin" in archive.read(name)
            for name in archive.namelist()
        ):
            raise ValueError("The APK does not contain the sideload adapter")
    badging = parse_badging(run(sdk_tool("aapt"), "dump", "badging", str(apk)))
    if args.previous_apk:
        previous = parse_badging(
            run(sdk_tool("aapt"), "dump", "badging", str(args.previous_apk))
        )
        validate_upgrade(badging, previous, args.fresh_package)
        verify_signer(args.previous_apk, LEGACY_CERTIFICATE if args.fresh_package else expected)
    elif args.fresh_package:
        raise ValueError("A fresh-package transition requires the verified predecessor APK")
    if args.fresh_package:
        if not args.canonical_previous_apk:
            raise ValueError("The canonical fcm.2 predecessor is required at the channel boundary")
        canonical = parse_badging(run(sdk_tool("aapt"), "dump", "badging", str(args.canonical_previous_apk)))
        if canonical["versionName"] != "0.2.0-fcm.2" or canonical["versionCode"] != 2:
            raise ValueError("The canonical predecessor must be the published fcm.2 build")
        validate_upgrade(badging, canonical)
        verify_signer(args.canonical_previous_apk, expected)
    elif args.canonical_previous_apk:
        raise ValueError("The additional canonical predecessor is only valid at the channel boundary")
    if (
        badging["packageName"] != PACKAGE_NAME
        or badging["minSdk"] != 26
        or any(badging[key] != identity[key] for key in ["versionCode", "versionName"])
    ):
        raise ValueError("Actual APK identity differs from the test build")
    permissions = run(sdk_tool("aapt"), "dump", "permissions", str(apk))
    if "android.permission.REQUEST_INSTALL_PACKAGES" not in permissions:
        raise ValueError("The test APK is missing its explicit install capability")
    notes = args.notes_file.read_text(encoding="utf-8").strip()
    if not notes or len(notes) > 12_000:
        raise ValueError("Release notes must contain 1 to 12000 characters")
    tag = "android-test-v" + identity["versionName"]
    name = "eimir-" + tag + ".apk"
    digest = hashlib.sha256(apk.read_bytes()).hexdigest()
    manifest = update_manifest(
        identity, notes, size=apk.stat().st_size, sha256=digest,
        asset_repository=args.asset_repository,
    )
    content = (json.dumps(manifest, ensure_ascii=False, indent=2) + "\n").encode()
    if len(content) > 32_768:
        raise ValueError("Encoded update manifest is too large")
    args.output_dir.mkdir(parents=True, exist_ok=True)
    if (args.output_dir / MARKER).exists():
        raise ValueError("Refusing to replace an existing release marker")
    destination = args.output_dir / name
    if destination.resolve() != apk:
        if destination.exists():
            raise ValueError("Refusing to overwrite an existing release APK")
        shutil.copyfile(apk, destination)
    (args.output_dir / "SHA256SUMS").write_text(f"{digest}  {name}\n")
    # This local marker is created last. Upload the APK before this marker too.
    marker = args.output_dir / (MARKER + ".tmp")
    marker.write_bytes(content)
    marker.replace(args.output_dir / MARKER)
    print(
        f"Verified {tag} for asset repository {args.asset_repository}; the APK reads updates from "
        f"{identity['updateRepository']}. Upload its APK first and {MARKER} last. "
        "No release was published."
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    builder = commands.add_parser("build")
    builder.add_argument("--version-name", required=True)
    builder.add_argument("--version-code", type=int, required=True)
    builder.add_argument("--output-dir", type=Path, required=True)
    builder.add_argument(
        "--unsigned",
        action="store_true",
        help="Local build checks only; not publishable",
    )
    builder.set_defaults(action=build)
    packager = commands.add_parser("package")
    packager.add_argument("--apk", type=Path, required=True)
    packager.add_argument("--certificate-sha256", required=True)
    packager.add_argument("--notes-file", type=Path, required=True)
    packager.add_argument("--output-dir", type=Path, required=True)
    packager.add_argument(
        "--asset-repository", type=validate_repository, required=True,
        help="GitHub owner/name the release is published to",
    )
    packager.add_argument(
        "--fresh-package", action="store_true",
        help="Only the explicitly approved test.38 to test.39 separate-install boundary",
    )
    packager.add_argument("--canonical-previous-apk", type=Path,
                          help="The existing same-key de.eimir.app fcm.2 APK at the channel boundary")
    continuity = packager.add_mutually_exclusive_group(required=True)
    continuity.add_argument(
        "--initial-release",
        action="store_true",
        help="Explicitly establish the first test-channel identity",
    )
    continuity.add_argument(
        "--previous-apk",
        type=Path,
        help="Verify increasing versionCode and signing continuity",
    )
    packager.set_defaults(action=package)
    args = parser.parse_args()
    try:
        args.action(args)
    except (
        ValueError,
        OSError,
        subprocess.CalledProcessError,
        zipfile.BadZipFile,
        KeyError,
    ) as error:
        parser.exit(1, f"Android test release failed: {error}\n")


if __name__ == "__main__":
    main()
