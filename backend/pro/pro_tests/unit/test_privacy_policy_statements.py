"""Concrete periods in the privacy policy must match the code that enforces them.

A failure means a product change contradicts a statement users read. Update
``legal/de/privacy-policy.md`` and its version together with the change
(``legal/README.md``).
"""

from __future__ import annotations

from datetime import timedelta
from pathlib import Path

import pytest
from eimir_pro.once_messages import service as once_messages
from eimir_pro.photo_sources import service as photo_sources
from eimir_pro.presence import service as presence

import tests
from eimir.auth import action_tokens, email_claims, tokens
from eimir.daily_checkins import retention as daily_checkin_retention
from eimir.engagement import retention as notification_retention
from eimir.jobs import maintenance
from eimir.relationship import invitations, policy
from eimir.support_reports import payload as support_report_payload
from eimir.support_reports import service as support_reports

# The legal documents live with the Core; ``tests`` is the Core test support.
DOCUMENT = Path(tests.__file__).resolve().parents[2] / "legal" / "de" / "privacy-policy.md"

STATEMENTS = [
    pytest.param(
        action_tokens.MAGIC_LINK_LIFETIME,
        timedelta(minutes=15),
        "Ein Anmeldelink gilt 15 Minuten",
        id="magic-link",
    ),
    pytest.param(
        action_tokens.SIGNUP_PROOF_LIFETIME,
        timedelta(minutes=15),
        "Ein Anmeldelink gilt 15 Minuten",
        id="signup-link",
    ),
    pytest.param(
        action_tokens.EMAIL_VERIFICATION_LIFETIME,
        timedelta(hours=24),
        "ein Link zur Bestätigung deiner Adresse 24 Stunden",
        id="email-verification",
    ),
    pytest.param(
        maintenance.RETENTION_INTERVAL,
        timedelta(hours=6),
        "in der Regel innerhalb von sechs Stunden nach Ablauf des Links",
        id="unused-signup-address",
    ),
    pytest.param(
        tokens.REFRESH_TOKEN_LIFETIME,
        timedelta(days=60),
        "Eine Sitzung endet nach 60 Tagen ohne Nutzung",
        id="idle-session",
    ),
    pytest.param(
        tokens.SESSION_ABSOLUTE_LIFETIME,
        timedelta(days=180),
        "spätestens aber nach 180 Tagen",
        id="absolute-session",
    ),
    pytest.param(
        invitations.INVITATION_LIFETIME,
        timedelta(days=7),
        "Einladungen für deinen Partner 7 Tage",
        id="invitation",
    ),
    pytest.param(
        email_claims.CLAIM_LIFETIME,
        timedelta(days=7),
        "eine beim Beitreten angegebene Adresse bestätigst, 7 Tage",
        id="noted-address-link",
    ),
    pytest.param(
        email_claims.CLAIM_RETENTION,
        timedelta(days=90),
        "90 Tage nach der letzten Angabe",
        id="noted-address",
    ),
    pytest.param(
        notification_retention.RETENTION,
        timedelta(days=90),
        "Diese Benachrichtigungen löschen wir 90 Tage nach ihrem Eingang",
        id="notification",
    ),
    pytest.param(
        policy.SPACE_OFFBOARDING_RETENTION,
        timedelta(days=30),
        "löschen wir ihn 30 Tage später mit allen Inhalten",
        id="orphaned-space",
    ),
    pytest.param(
        once_messages.LIFETIME,
        timedelta(hours=24),
        "Ungeöffnete Einmalnachrichten löschen wir nach 24 Stunden",
        id="unopened-once-message",
    ),
    pytest.param(
        once_messages.CLAIM_LIFETIME,
        timedelta(minutes=5),
        "die Ansicht endet mit dem Schließen, spätestens nach fünf Minuten",
        id="opened-once-message",
    ),
    pytest.param(
        photo_sources._LIFETIME,
        timedelta(minutes=10),
        "Eine Auswahl verfällt nach zehn Minuten",
        id="photo-source-selection",
    ),
    pytest.param(
        presence.SNAPSHOT_TTL,
        timedelta(hours=24),
        "spätestens 24 Stunden nach der Messung löschen wir sie",
        id="partner-location-snapshot",
    ),
    pytest.param(
        daily_checkin_retention.SCAN_INTERVAL,
        timedelta(hours=1),
        "beim nächsten automatischen Aufräumen, das jede Stunde läuft",
        id="daily-check-in-cleanup-interval",
    ),
    pytest.param(
        support_reports.CLOSED_RETENTION,
        timedelta(days=90),
        "Eine abgeschlossene Meldung löschen wir 90 Tage nach ihrem Abschluss",
        id="closed-support-report",
    ),
    pytest.param(
        support_reports.MAX_RETENTION,
        timedelta(days=365),
        "jede Meldung spätestens 365 Tage nach dem Absenden",
        id="any-support-report",
    ),
]

LIMITS = [
    pytest.param(
        support_report_payload.NOTE_MAX_CHARACTERS,
        2000,
        "deinen Text mit höchstens 2.000 Zeichen",
        id="support-report-note",
    ),
    pytest.param(
        support_report_payload.REPLY_MAX_CHARACTERS,
        500,
        "einmal kurz antworten, mit höchstens 500 Zeichen",
        id="support-report-reply",
    ),
]


@pytest.mark.parametrize(("actual", "stated", "sentence"), STATEMENTS)
def test_privacy_policy_period_matches_code(
    actual: timedelta, stated: timedelta, sentence: str
) -> None:
    text = " ".join(DOCUMENT.read_text(encoding="utf-8").split())

    assert sentence in text, f"The privacy policy no longer states: {sentence}"
    assert actual == stated, (
        f"The code now uses {actual}, but the privacy policy states {stated}. "
        "Update legal/de/privacy-policy.md and its version with the change."
    )


@pytest.mark.parametrize(("actual", "stated", "sentence"), LIMITS)
def test_privacy_policy_limit_matches_code(actual: int, stated: int, sentence: str) -> None:
    text = " ".join(DOCUMENT.read_text(encoding="utf-8").split())

    assert sentence in text, f"The privacy policy no longer states: {sentence}"
    assert actual == stated, (
        f"The code now allows {actual}, but the privacy policy states {stated}. "
        "Update legal/de/privacy-policy.md and its version with the change."
    )


def test_privacy_policy_is_an_informational_draft() -> None:
    text = DOCUMENT.read_text(encoding="utf-8")

    assert text.startswith("---\ndocument: privacy-policy\nlocale: de-DE\n")
    assert "\nstatus: draft\n" in text
    assert "Du musst ihnen nicht zustimmen." in text
