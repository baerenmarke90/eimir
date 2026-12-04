"""SMTP mail adapter.

Uses ``smtplib`` from the standard library. A separate client dependency would
add little value for a protocol Python already provides.
"""

from __future__ import annotations

import base64
import hmac
import logging
import smtplib
from collections.abc import Buffer, Callable
from email.message import EmailMessage
from email.utils import formatdate, make_msgid
from typing import overload

from eimir.mail.base import MailMessage, MailSender, MailTransportError

log = logging.getLogger(__name__)

TIMEOUT_SECONDS = 15.0
"""A stalled mail server must not hold a request indefinitely."""

MAX_AUTH_CHALLENGES = 5
"""A server that keeps challenging is broken; same bound as ``smtplib``."""


def _auth_payload(text: str) -> str:
    return base64.b64encode(text.encode("utf-8")).decode("ascii")


class Utf8AuthSmtp(smtplib.SMTP):
    """``smtplib.SMTP`` that sends AUTH credentials as UTF-8.

    ``smtplib`` encodes every AUTH response as ASCII (bpo-29750, still the case
    in Python 3.15), so a password with a character such as ``ä`` raises
    ``UnicodeEncodeError``. RFC 4616 defines the SASL PLAIN identity and
    password as UTF-8 and RFC 4954 only base64-encodes the octets, so UTF-8 is
    the standard encoding. ASCII credentials produce the same bytes as before.

    Only the encoding changes: mechanism selection and the PLAIN/LOGIN response
    objects stay with ``smtplib``; CRAM-MD5 only changes its HMAC key encoding.
    """

    def auth(
        self,
        mechanism: str,
        authobject: Callable[..., str | None],
        *,
        initial_response_ok: bool = True,
    ) -> tuple[int, bytes]:
        mechanism = mechanism.upper()
        initial_response = authobject() if initial_response_ok else None
        if initial_response is not None:
            code, response = self.docmd("AUTH", f"{mechanism} {_auth_payload(initial_response)}")
            # ``auth_login`` reads this counter to choose user or password.
            self._auth_challenge_count = 1
        else:
            code, response = self.docmd("AUTH", mechanism)
            self._auth_challenge_count = 0
        while code == 334:
            self._auth_challenge_count += 1
            if self._auth_challenge_count > MAX_AUTH_CHALLENGES:
                raise smtplib.SMTPException("Server AUTH mechanism did not finish.")
            answer = authobject(base64.decodebytes(response))
            code, response = self.docmd(_auth_payload(answer or ""))
        if code in (235, 503):
            return code, response
        raise smtplib.SMTPAuthenticationError(code, response)

    @overload
    def auth_cram_md5(self, challenge: None = None) -> None: ...

    @overload
    def auth_cram_md5(self, challenge: Buffer) -> str: ...

    def auth_cram_md5(self, challenge: Buffer | None = None) -> str | None:
        # CRAM-MD5 has no initial response; the HMAC key is the UTF-8 password.
        if challenge is None:
            return None
        digest = hmac.new(self.password.encode("utf-8"), challenge, "md5").hexdigest()
        return f"{self.user} {digest}"


class SmtpMailSender(MailSender):
    def __init__(
        self,
        *,
        host: str,
        port: int,
        username: str = "",
        password: str = "",
        use_starttls: bool = True,
        sender_address: str,
    ) -> None:
        self.host = host
        self.port = port
        self.username = username
        self.password = password
        self.use_starttls = use_starttls
        self.sender_address = sender_address

    def _sender_domain(self) -> str | None:
        _, _, domain = self.sender_address.rpartition("@")
        return domain.strip(" >") or None

    def send(self, message: MailMessage) -> None:
        email_message = EmailMessage()
        email_message["From"] = self.sender_address
        email_message["To"] = message.to
        email_message["Subject"] = message.subject
        # smtplib adds neither header. Some providers rewrite a missing one and
        # some spam filters penalise it, so set both here.
        email_message["Date"] = formatdate(localtime=False)
        email_message["Message-ID"] = make_msgid(domain=self._sender_domain())
        # RFC 3834: tell auto-responders that nobody wrote this message by hand,
        # so an out-of-office reply is not sent back to the system address.
        email_message["Auto-Submitted"] = "auto-generated"
        email_message["X-Auto-Response-Suppress"] = "All"
        email_message.set_content(message.body)
        if message.html is not None:
            email_message.add_alternative(message.html, subtype="html")
            if message.inline_images:
                # multipart/alternative[text/plain, multipart/related[text/html,
                # image/*]]: the images belong to the HTML part only, so a
                # text-only client neither shows nor lists them.
                html_part = email_message.get_body(preferencelist=("html",))
                assert html_part is not None
                for image in message.inline_images:
                    html_part.add_related(
                        image.data,
                        maintype="image",
                        subtype=image.subtype,
                        cid=f"<{image.content_id}>",
                        disposition="inline",
                        filename=image.filename,
                    )
        if message.language:
            # After the body: turning the message multipart moves every
            # Content-* header already present into the first part.
            email_message["Content-Language"] = message.language

        try:
            with Utf8AuthSmtp(self.host, self.port, timeout=TIMEOUT_SECONDS) as connection:
                if self.use_starttls:
                    connection.starttls()
                if self.username:
                    self._login(connection)
                connection.send_message(email_message)
        except (OSError, smtplib.SMTPException) as error:
            # Keep transport details behind this boundary so an error response
            # cannot expose provider text or recipient information.
            log.warning("mail transport failed", extra={"host": self.host})
            raise MailTransportError("The message could not be delivered.") from error

    def _login(self, connection: smtplib.SMTP) -> None:
        try:
            connection.login(self.username, self.password)
        except UnicodeError:
            # Only credentials that are not valid Unicode text get here, for
            # example undecodable bytes read from the environment. The exception
            # text and offsets would reveal parts of the secret, so neither is
            # logged and the cause is not chained.
            log.warning(
                "SMTP credentials cannot be encoded as UTF-8; check EIMIR_SMTP_USERNAME "
                "and EIMIR_SMTP_PASSWORD",
                extra={"host": self.host},
            )
            raise MailTransportError("The message could not be delivered.") from None
