"""Registry and minimal content validators for supported document types."""

from dataclasses import dataclass
from pathlib import Path
from typing import Protocol


class DocumentHandler(Protocol):
    document_type: str
    extensions: tuple[str, ...]

    def validate(self, path: Path) -> bool: ...


@dataclass(frozen=True)
class SignatureHandler:
    document_type: str
    extensions: tuple[str, ...]
    signature: bytes

    def validate(self, path):
        try:
            with path.open("rb") as document:
                return document.read(len(self.signature)) == self.signature
        except OSError:
            return False


class HandlerRegistry:
    def __init__(self):
        self._handlers = {}

    def register(self, handler):
        document_type = handler.document_type.strip().lower()
        if not document_type:
            raise ValueError("document type cannot be blank")
        for extension in handler.extensions:
            normalized = extension.lower()
            if not normalized.startswith(".") or normalized == ".":
                raise ValueError("handler extensions must start with a dot")
            if normalized in self._handlers:
                raise ValueError("document extension is already registered")
            self._handlers[normalized] = handler

    def for_filename(self, filename):
        extension = Path(filename).suffix.lower()
        try:
            return self._handlers[extension]
        except KeyError as exc:
            raise LookupError("unsupported document extension") from exc

    def extensions(self):
        return frozenset(self._handlers)


def build_default_registry():
    registry = HandlerRegistry()
    registry.register(SignatureHandler("pdf", (".pdf",), b"%PDF-"))
    registry.register(SignatureHandler("png", (".png",), b"\x89PNG\r\n\x1a\n"))
    registry.register(SignatureHandler("jpeg", (".jpg", ".jpeg"), b"\xff\xd8\xff"))
    return registry
