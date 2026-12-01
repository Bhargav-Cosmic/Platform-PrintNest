"""Bounded, HTTPS-only download of server-granted documents."""

import hashlib
import hmac
import os
import re
import tempfile
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import urlopen


MAX_GRANT_BYTES = 100 * 1024 * 1024
_SHA256 = re.compile(r"^[0-9a-fA-F]{64}$")


class DownloadError(ValueError):
    pass


def _validate_grant(grant, allowed_extensions):
    filename = grant.filename
    if (
        not filename
        or filename in {".", ".."}
        or "/" in filename
        or "\\" in filename
        or any(ord(char) < 32 or ord(char) == 127 for char in filename)
    ):
        raise DownloadError("grant filename is unsafe")
    if Path(filename).suffix.lower() not in {ext.lower() for ext in allowed_extensions}:
        raise DownloadError("grant filename extension is unsupported")
    try:
        parts = urlsplit(grant.url)
    except (TypeError, ValueError) as exc:
        raise DownloadError("grant URL is invalid") from exc
    if parts.scheme.lower() != "https" or not parts.hostname or parts.username or parts.password:
        raise DownloadError("file grant URL must use HTTPS and contain no credentials")
    if not _SHA256.fullmatch(grant.sha256 or ""):
        raise DownloadError("grant SHA-256 digest is invalid")
    if not isinstance(grant.max_bytes, int) or not (1 <= grant.max_bytes <= MAX_GRANT_BYTES):
        raise DownloadError("grant byte limit is invalid")


def download_grant(grant, allowed_extensions, temp_dir, timeout=30):
    """Download to a uniquely-created temp file; caller owns its cleanup."""
    _validate_grant(grant, allowed_extensions)
    directory = Path(temp_dir)
    directory.mkdir(parents=True, exist_ok=True)
    suffix = Path(grant.filename).suffix.lower()
    descriptor, filename = tempfile.mkstemp(prefix="printnest-", suffix=suffix, dir=str(directory))
    target = Path(filename)
    digest = hashlib.sha256()
    total = 0
    try:
        with os.fdopen(descriptor, "wb") as output:
            with urlopen(grant.url, timeout=timeout) as response:
                final_url = urlsplit(response.geturl())
                if final_url.scheme.lower() != "https" or not final_url.hostname:
                    raise DownloadError("download redirected outside HTTPS")
                declared_size = response.headers.get("Content-Length")
                if declared_size:
                    try:
                        if int(declared_size) > grant.max_bytes:
                            raise DownloadError("download exceeds the granted size")
                    except ValueError as exc:
                        raise DownloadError("download has an invalid Content-Length") from exc
                while True:
                    block = response.read(min(64 * 1024, grant.max_bytes - total + 1))
                    if not block:
                        break
                    total += len(block)
                    if total > grant.max_bytes:
                        raise DownloadError("download exceeds the granted size")
                    output.write(block)
                    digest.update(block)
        if not hmac.compare_digest(digest.hexdigest().lower(), grant.sha256.lower()):
            raise DownloadError("download digest does not match the grant")
        return target
    except Exception:
        try:
            target.unlink(missing_ok=True)
        except OSError:
            pass
        raise
