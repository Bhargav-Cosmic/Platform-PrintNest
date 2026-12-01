"""Persistent local idempotency ledger for server job IDs."""

import json
import re
import sqlite3
from pathlib import Path

from .models import JobResult, JobState, ResultCode


_JOB_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$")


class JobLedger:
    def __init__(self, path):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._connection = sqlite3.connect(str(self.path, ), timeout=10)
        self._connection.execute(
            """
            CREATE TABLE IF NOT EXISTS jobs (
                job_id TEXT PRIMARY KEY,
                state TEXT NOT NULL,
                code TEXT NOT NULL,
                message TEXT NOT NULL
            )
            """
        )
        self._connection.commit()

    def begin(self, job_id):
        if not isinstance(job_id, str) or not _JOB_ID.fullmatch(job_id):
            raise ValueError("job ID is invalid")
        try:
            self._connection.execute(
                "INSERT INTO jobs (job_id, state, code, message) VALUES (?, ?, ?, ?)",
                (job_id, JobState.CLAIMED.value, ResultCode.READY.value, "claimed locally"),
            )
            self._connection.commit()
            return True
        except sqlite3.IntegrityError:
            return False

    def record(self, result):
        self._connection.execute(
            """
            INSERT INTO jobs (job_id, state, code, message) VALUES (?, ?, ?, ?)
            ON CONFLICT(job_id) DO UPDATE SET
                state=excluded.state, code=excluded.code, message=excluded.message
            """,
            (result.job_id, result.state.value, result.code.value, result.message),
        )
        self._connection.commit()

    def get(self, job_id):
        row = self._connection.execute(
            "SELECT job_id, state, code, message FROM jobs WHERE job_id = ?", (job_id,)
        ).fetchone()
        if row is None:
            return None
        return JobResult(row[0], JobState(row[1]), ResultCode(row[2]), row[3])

    def close(self):
        self._connection.close()
