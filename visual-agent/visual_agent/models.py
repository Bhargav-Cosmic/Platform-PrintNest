"""Small, bounded data types shared by the visual agent."""

from dataclasses import dataclass
from enum import Enum


class JobState(str, Enum):
    RECEIVED = "received"
    CLAIMED = "claimed"
    DOWNLOADED = "downloaded"
    VALIDATED = "validated"
    READY_FOR_REVIEW = "ready_for_review"
    NOT_SUBMITTED = "not_submitted"
    FAILED = "failed"


class ResultCode(str, Enum):
    READY = "ready"
    DUPLICATE = "duplicate"
    NOT_SUBMITTED = "not_submitted"
    UNSUPPORTED = "unsupported"
    INVALID = "invalid"
    ERROR = "error"


@dataclass(frozen=True)
class FileGrant:
    """Short-lived server grant for one downloadable document."""

    url: str
    filename: str
    sha256: str
    max_bytes: int


@dataclass(frozen=True)
class Job:
    job_id: str
    document_type: str
    file_grant: FileGrant


@dataclass(frozen=True)
class JobResult:
    job_id: str
    state: JobState
    code: ResultCode
    message: str
