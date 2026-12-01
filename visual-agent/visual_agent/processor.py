"""Local validation pipeline; successful processing ends at human review."""

from pathlib import Path

from .download import download_grant
from .models import JobResult, JobState, ResultCode


class JobProcessor:
    def __init__(self, registry, ledger, downloader=download_grant):
        self.registry = registry
        self.ledger = ledger
        self.downloader = downloader

    def process(self, job, temp_dir):
        if not self.ledger.begin(job.job_id):
            return JobResult(
                job.job_id,
                JobState.FAILED,
                ResultCode.DUPLICATE,
                "job ID was already seen; duplicate was not processed",
            )
        try:
            handler = self.registry.for_filename(job.file_grant.filename)
            if handler.document_type != job.document_type.lower():
                raise ValueError("job document type does not match its granted filename")
            path = self.downloader(job.file_grant, handler.extensions, Path(temp_dir))
            if not handler.validate(path):
                raise ValueError("document signature validation failed")
            result = JobResult(
                job.job_id,
                JobState.READY_FOR_REVIEW,
                ResultCode.READY,
                "document validated; no print action was performed",
            )
        except LookupError:
            result = JobResult(
                job.job_id, JobState.FAILED, ResultCode.UNSUPPORTED,
                "document type is not supported",
            )
        except Exception:
            # Never persist raw transport exceptions: they may contain signed URLs.
            result = JobResult(
                job.job_id, JobState.FAILED, ResultCode.INVALID,
                "document grant or content validation failed",
            )
        self.ledger.record(result)
        return result
