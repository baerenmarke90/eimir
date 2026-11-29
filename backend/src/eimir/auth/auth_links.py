"""Build and deliver the one-time links of authentication mail."""

from __future__ import annotations

import logging
from urllib.parse import quote

from eimir.config import get_settings
from eimir.mail import MailMessage, MailSender, MailTransportError

log = logging.getLogger(__name__)


def link(path: str, token: str) -> str:
    """Build the address placed into authentication mail.

    The base comes from configuration rather than a request header. Otherwise a
    forged Host header could redirect the link to an attacker-controlled server
    and cause the recipient to hand over the token there.
    """
    base = get_settings().public_base_url.rstrip("/")
    return f"{base}/{path.lstrip('/')}#token={quote(token)}"


def deliver(mail: MailSender, message: MailMessage) -> None:
    """Deliver mail without turning transport failure into an oracle.

    A mail-server failure must not change the response, because that could make
    known and unknown addresses distinguishable. Log the transport failure
    without message content or tokens.
    """
    try:
        mail.send(message)
    except MailTransportError:
        log.warning("could not deliver auth mail")
