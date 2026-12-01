"""Environment-backed configuration; pairing secrets are never logged."""

from dataclasses import dataclass
import os
from urllib.parse import urlsplit, urlunsplit


class ConfigurationError(ValueError):
    pass


@dataclass(frozen=True)
class AgentConfig:
    server_url: str
    pairing_code: str
    allow_submit: bool = False


def load_config(environ=None):
    source = os.environ if environ is None else environ
    server_url = (source.get("PRINTNEST_SERVER_URL") or "").strip()
    pairing_code = (source.get("PRINTNEST_PAIRING_CODE") or "").strip()
    if not server_url:
        raise ConfigurationError("PRINTNEST_SERVER_URL is required")
    if not pairing_code:
        raise ConfigurationError("PRINTNEST_PAIRING_CODE is required")

    try:
        parts = urlsplit(server_url)
        hostname = parts.hostname
        parts.port  # Force validation of malformed port numbers.
    except ValueError as exc:
        raise ConfigurationError("PRINTNEST_SERVER_URL is invalid") from exc
    local_hosts = {"localhost", "127.0.0.1", "::1"}
    secure = parts.scheme.lower() == "https"
    local_development = parts.scheme.lower() == "http" and hostname in local_hosts
    if (
        not hostname
        or not (secure or local_development)
        or parts.username is not None
        or parts.password is not None
        or parts.query
        or parts.fragment
    ):
        raise ConfigurationError(
            "PRINTNEST_SERVER_URL must be HTTPS (HTTP is allowed for loopback development)"
        )
    normalized = urlunsplit((parts.scheme.lower(), parts.netloc, parts.path.rstrip("/"), "", ""))
    allow_submit = (source.get("PRINTNEST_ALLOW_SUBMIT") or "").strip().lower() in {
        "1", "true", "yes",
    }
    return AgentConfig(normalized, pairing_code, allow_submit)
