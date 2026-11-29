"""Invitation intent is bound to the proof without a browser continuation."""

from types import SimpleNamespace
from unittest.mock import Mock
from urllib.parse import parse_qs, urlsplit

import pytest
from sqlalchemy.orm import Session

from eimir.auth import auth_links, cloud
from eimir.auth.tokens import hash_token
from eimir.i18n import text
from eimir.mail import MailSender


@pytest.mark.parametrize("invitation", [None, "invite+&=#/with spaces"])
@pytest.mark.parametrize("language", ["de", "en"])
def test_signup_mail_binds_only_the_invitation_hash_to_the_proof(
    monkeypatch: pytest.MonkeyPatch, invitation: str | None, language: str
) -> None:
    session = Mock(spec=Session)
    session.scalar.return_value = None
    mail = Mock(spec=MailSender)
    issue = Mock(return_value=(None, SimpleNamespace(token="mailbox-proof")))
    monkeypatch.setattr(cloud, "ensure_self_service_signup_supported", lambda: None)
    monkeypatch.setattr(cloud.rate_limit, "check", Mock())
    monkeypatch.setattr(cloud.rate_limit, "record_attempt", Mock())
    monkeypatch.setattr(cloud.action_tokens, "issue_signup_proof", issue)
    monkeypatch.setattr(
        auth_links,
        "get_settings",
        lambda: SimpleNamespace(public_base_url="https://eimir.invalid"),
    )

    cloud.request_signup(
        session,
        email="partner@example.invalid",
        mail=mail,
        client_host="127.0.0.1",
        invitation_token=invitation,
        requested_locale=language,
    )

    message = mail.send.call_args.args[0]
    assert message.subject == text("auth.signup.subject", language)
    link = next(line for line in message.body.splitlines() if line.startswith("https://"))
    parsed = urlsplit(link)
    assert parsed.scheme == "https"
    assert parsed.netloc == "eimir.invalid"
    assert parsed.path == "/auth/signup"
    assert parsed.query == ""
    assert parse_qs(parsed.fragment, strict_parsing=True) == {"token": ["mailbox-proof"]}
    if invitation is not None:
        assert invitation not in message.body
    assert message.to == "partner@example.invalid"
    issue.assert_called_once_with(
        session,
        "partner@example.invalid",
        invitation_token_hash=hash_token(invitation) if invitation is not None else None,
        accepted_terms_version=None,
    )
    # The only read resolves recipient metadata; proof issuance owns all writes.
    assert [operation[0] for operation in session.mock_calls] == ["scalar"]
