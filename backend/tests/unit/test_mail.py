"""Boundary to outgoing mail delivery."""

from __future__ import annotations

import base64
import hmac
import io
import logging
import smtplib
from typing import Any

import pytest

from eimir.config import Environment, LogFormat, MailTransport, get_settings
from eimir.mail import (
    InlineImage,
    LoggingMailSender,
    MailMessage,
    MailTransportError,
    SmtpMailSender,
)
from eimir.mail import smtp as smtp_module
from eimir.mail.smtp import Utf8AuthSmtp
from eimir.observability.formatting import configure_logging


@pytest.fixture
def configured_log_stream():  # type: ignore[no-untyped-def]
    """Capture the real configured logging pipeline without leaking global state."""
    root_logger = logging.getLogger()
    mail_logger = logging.getLogger("eimir.mail.log")
    original_root_handlers = list(root_logger.handlers)
    original_root_level = root_logger.level
    original_mail_handlers = list(mail_logger.handlers)
    original_mail_level = mail_logger.level
    original_mail_propagate = mail_logger.propagate
    noisy_loggers = ("httpx", "httpx2", "httpcore", "urllib3")
    original_noisy_levels = {name: logging.getLogger(name).level for name in noisy_loggers}

    stream = io.StringIO()

    def configure(settings):  # type: ignore[no-untyped-def]
        configure_logging(settings)
        for logger in (root_logger, mail_logger):
            for handler in logger.handlers:
                if isinstance(handler, logging.StreamHandler):
                    handler.setStream(stream)
        return stream

    yield configure

    for handler in list(root_logger.handlers):
        root_logger.removeHandler(handler)
        if handler not in original_root_handlers:
            handler.close()
    for handler in original_root_handlers:
        root_logger.addHandler(handler)
    root_logger.setLevel(original_root_level)

    for handler in list(mail_logger.handlers):
        mail_logger.removeHandler(handler)
        if handler not in original_mail_handlers:
            handler.close()
    for handler in original_mail_handlers:
        mail_logger.addHandler(handler)
    mail_logger.setLevel(original_mail_level)
    mail_logger.propagate = original_mail_propagate

    for name, level in original_noisy_levels.items():
        logging.getLogger(name).setLevel(level)


class TestMessage:
    def test_normal_message(self) -> None:
        message = MailMessage(to="anna@example.org", subject="Hallo", body="Text")
        assert message.to == "anna@example.org"

    @pytest.mark.parametrize(
        ("recipient", "subject"),
        [
            ("anna@example.org\nBcc: mit@example.org", "Hallo"),
            ("anna@example.org", "Hallo\r\nBcc: mit@example.org"),
        ],
    )
    def test_line_break_would_be_header_injection(self, recipient: str, subject: str) -> None:
        with pytest.raises(ValueError):
            MailMessage(to=recipient, subject=subject, body="Text")

    @pytest.mark.parametrize(("recipient", "subject"), [("", "Hallo"), ("a@b.de", "  ")])
    def test_empty_required_fields(self, recipient: str, subject: str) -> None:
        with pytest.raises(ValueError):
            MailMessage(to=recipient, subject=subject, body="Text")


class TestInlineImage:
    @pytest.mark.parametrize("content_id", ["", "a\r\nX-Evil: 1", "<a@b>", " a@b", 'a"b'])
    def test_identifiers_cannot_break_their_header(self, content_id: str) -> None:
        with pytest.raises(ValueError):
            InlineImage(content_id=content_id, data=b"x")

    def test_empty_data_is_rejected(self) -> None:
        with pytest.raises(ValueError):
            InlineImage(content_id="a@b", data=b"")


class TestLogAdapter:
    def test_refuses_service_in_production(self, monkeypatch) -> None:  # type: ignore[no-untyped-def]
        """Otherwise a valid one-time token would appear in the log."""
        settings = get_settings().model_copy(update={"environment": Environment.PRODUCTION})
        monkeypatch.setattr("eimir.mail.log.get_settings", lambda: settings)

        with pytest.raises(RuntimeError):
            LoggingMailSender().send(MailMessage(to="a@b.de", subject="x", body="y"))

    def test_writes_message_in_development(self, caplog) -> None:  # type: ignore[no-untyped-def]
        with caplog.at_level("INFO"):
            LoggingMailSender().send(MailMessage(to="a@b.de", subject="x", body="link"))
        assert "link" in caplog.text

    def test_inline_images_are_counted_not_dumped(self, caplog) -> None:  # type: ignore[no-untyped-def]
        image = InlineImage(content_id="logo@mail.eimir", data=b"\x89PNG-secret-bytes")
        caplog.set_level(logging.INFO, logger="eimir.mail.log")
        LoggingMailSender().send(
            MailMessage(
                to="a@example.org",
                subject="Hallo",
                body="Text",
                html="<p>x</p>",
                inline_images=(image,),
            )
        )
        assert "PNG-secret-bytes" not in caplog.text
        assert base64.b64encode(image.data).decode() not in caplog.text
        assert any(getattr(record, "inline_images", None) == 1 for record in caplog.records)

    @pytest.mark.parametrize(
        ("path", "token"),
        [
            ("auth/magic-link", "magic-link-token-123"),
            ("auth/verify-email", "verification-token-456"),
            ("auth/recovery", "recovery-token-789"),
        ],
    )
    @pytest.mark.parametrize("log_format", [LogFormat.TEXT, LogFormat.JSON])
    @pytest.mark.parametrize("separator", ["?", "#"])
    def test_auth_link_survives_configured_log_delivery(
        self,
        monkeypatch,  # type: ignore[no-untyped-def]
        configured_log_stream,  # type: ignore[no-untyped-def]
        path: str,
        token: str,
        log_format: LogFormat,
        separator: str,
    ) -> None:
        settings = get_settings().model_copy(
            update={
                "environment": Environment.DEVELOPMENT,
                "mail_transport": MailTransport.LOG,
                "log_format": log_format,
            }
        )
        monkeypatch.setattr("eimir.mail.log.get_settings", lambda: settings)
        stream = configured_log_stream(settings)
        link = f"http://localhost:8080/{path}{separator}token={token}"

        LoggingMailSender().send(
            MailMessage(to="operator@example.test", subject="Auth link", body=link)
        )

        output = stream.getvalue()
        assert link in output
        assert output.count(token) == 1

    @pytest.mark.parametrize(("separator", "suffix"), [("?", "?token=[REDACTED]"), ("#", "")])
    def test_normal_application_log_still_redacts_action_token(
        self,
        configured_log_stream,  # type: ignore[no-untyped-def]
        separator: str,
        suffix: str,
    ) -> None:
        settings = get_settings().model_copy(
            update={
                "environment": Environment.DEVELOPMENT,
                "mail_transport": MailTransport.LOG,
                "log_format": LogFormat.TEXT,
            }
        )
        stream = configured_log_stream(settings)
        token = "ordinary-log-token-123"
        link = f"http://localhost:8080/auth/magic-link{separator}token={token}"

        logging.getLogger("eimir.auth.test").info("received link %s", link)

        output = stream.getvalue()
        assert token not in output
        assert output.rstrip().endswith(f"/auth/magic-link{suffix}")

    @pytest.mark.parametrize(("separator", "suffix"), [("?", "?token=[REDACTED]"), ("#", "")])
    def test_mail_logger_is_redacted_when_transport_is_not_log(
        self,
        configured_log_stream,  # type: ignore[no-untyped-def]
        separator: str,
        suffix: str,
    ) -> None:
        settings = get_settings().model_copy(
            update={
                "environment": Environment.TEST,
                "mail_transport": MailTransport.SMTP,
                "log_format": LogFormat.TEXT,
            }
        )
        stream = configured_log_stream(settings)
        token = "smtp-context-token-456"
        link = f"http://localhost:8080/auth/verify-email{separator}token={token}"

        logging.getLogger("eimir.mail.log").info("mail body:\n%s", link)

        output = stream.getvalue()
        assert token not in output
        assert output.rstrip().endswith(f"/auth/verify-email{suffix}")


class TestSmtpAdapter:
    def test_delivery_failure_becomes_its_own_type(self, monkeypatch) -> None:  # type: ignore[no-untyped-def]
        """The caller can recognize a delivery failure without text matching."""

        def broken(*args: Any, **kwargs: Any) -> None:
            raise smtplib.SMTPException("no server")

        monkeypatch.setattr(smtp_module, "Utf8AuthSmtp", broken)
        adapter = SmtpMailSender(host="localhost", port=25, sender_address="no-reply@localhost")

        with pytest.raises(MailTransportError):
            adapter.send(MailMessage(to="a@b.de", subject="x", body="y"))

    def test_network_failure_becomes_the_same_type(self, monkeypatch) -> None:  # type: ignore[no-untyped-def]
        def broken(*args: Any, **kwargs: Any) -> None:
            raise OSError("no route")

        monkeypatch.setattr(smtp_module, "Utf8AuthSmtp", broken)
        adapter = SmtpMailSender(host="localhost", port=25, sender_address="no-reply@localhost")

        with pytest.raises(MailTransportError):
            adapter.send(MailMessage(to="a@b.de", subject="x", body="y"))

    def test_unencodable_credentials_become_a_transport_failure(
        self,
        monkeypatch,  # type: ignore[no-untyped-def]
        caplog,  # type: ignore[no-untyped-def]
    ) -> None:
        """Even UTF-8 cannot encode a lone surrogate; that must not become a 500."""
        # Undecodable environment bytes arrive as surrogate escapes.
        secret = "geheim-\udcff-passwort"
        sent: list[object] = []

        class EncodingSmtp:
            def __init__(self, *args: Any, **kwargs: Any) -> None:
                pass

            def __enter__(self) -> EncodingSmtp:
                return self

            def __exit__(self, *args: object) -> None:
                return None

            def starttls(self) -> None:
                return None

            def login(self, user: str, password: str) -> None:
                f"\0{user}\0{password}".encode()

            def send_message(self, message: object) -> None:
                sent.append(message)

        monkeypatch.setattr(smtp_module, "Utf8AuthSmtp", EncodingSmtp)
        adapter = SmtpMailSender(
            host="localhost",
            port=587,
            username="mailer",
            password=secret,
            sender_address="no-reply@localhost",
        )

        with caplog.at_level("WARNING"), pytest.raises(MailTransportError) as raised:
            adapter.send(MailMessage(to="a@b.de", subject="x", body="y"))

        assert sent == []
        # Neither the exception chain nor the log may carry the secret.
        assert raised.value.__cause__ is None
        assert raised.value.__suppress_context__ is True
        assert "cannot be encoded" in caplog.text
        assert "geheim" not in caplog.text
        assert "passwort" not in caplog.text


def _b64(text: str) -> str:
    return base64.b64encode(text.encode("utf-8")).decode("ascii")


def _scripted_login(
    connection: smtplib.SMTP,
    mechanism: str,
    replies: list[tuple[int, bytes]],
    user: str,
    password: str,
) -> list[tuple[str, ...]]:
    """Log in against scripted server replies and return the sent commands."""
    commands: list[tuple[str, ...]] = []

    def docmd(*args: str) -> tuple[int, bytes]:
        commands.append(args)
        return replies.pop(0)

    connection.ehlo_resp = b"smtp.example"
    connection.esmtp_features = {"auth": mechanism}
    connection.docmd = docmd  # type: ignore[method-assign,assignment]
    connection.login(user, password)
    assert replies == []
    return commands


class TestUtf8Auth:
    """RFC 4616/4954: SMTP AUTH sends the UTF-8 octets base64-encoded."""

    @pytest.mark.parametrize("password", ["pässwort-ß€", "password"])
    def test_plain_sends_utf8_credentials(self, password: str) -> None:
        commands = _scripted_login(
            Utf8AuthSmtp(), "PLAIN", [(235, b"ok")], user="mäiler", password=password
        )

        expected = _b64("\0mäiler\0" + password)
        assert commands == [("AUTH", f"PLAIN {expected}")]

    def test_login_sends_utf8_user_and_password(self) -> None:
        replies = [(334, base64.b64encode(b"Password:")), (235, b"ok")]
        commands = _scripted_login(
            Utf8AuthSmtp(), "LOGIN", replies, user="mäiler", password="pässwort"
        )

        assert commands == [("AUTH", f"LOGIN {_b64('mäiler')}"), (_b64("pässwort"),)]

    def test_cram_md5_uses_the_utf8_password_as_key(self) -> None:
        challenge = b"<1896.697170952@postoffice.example>"
        replies = [(334, base64.b64encode(challenge)), (235, b"ok")]
        commands = _scripted_login(
            Utf8AuthSmtp(), "CRAM-MD5", replies, user="mailer", password="pässwort"
        )

        digest = hmac.new("pässwort".encode(), challenge, "md5").hexdigest()
        assert commands == [("AUTH", "CRAM-MD5"), (_b64(f"mailer {digest}"),)]

    @pytest.mark.parametrize(
        ("mechanism", "replies"),
        [
            ("PLAIN", [(235, b"ok")]),
            ("LOGIN", [(334, base64.b64encode(b"Password:")), (235, b"ok")]),
            ("CRAM-MD5", [(334, base64.b64encode(b"<1.2@example>")), (235, b"ok")]),
        ],
    )
    def test_ascii_credentials_match_the_standard_library(
        self, mechanism: str, replies: list[tuple[int, bytes]]
    ) -> None:
        ours = _scripted_login(
            Utf8AuthSmtp(), mechanism, list(replies), user="mailer", password="secret"
        )
        stock = _scripted_login(
            smtplib.SMTP(), mechanism, list(replies), user="mailer", password="secret"
        )

        assert ours == stock

    def test_rejected_credentials_still_raise_the_smtplib_error(self) -> None:
        with pytest.raises(smtplib.SMTPAuthenticationError):
            _scripted_login(
                Utf8AuthSmtp(), "PLAIN", [(535, b"no")], user="mailer", password="pässwort"
            )

    def test_endless_challenges_are_bounded(self) -> None:
        replies = [(334, base64.b64encode(b"again"))] * 10

        with pytest.raises(smtplib.SMTPException):
            _scripted_login(Utf8AuthSmtp(), "LOGIN", replies, user="mailer", password="pässwort")
