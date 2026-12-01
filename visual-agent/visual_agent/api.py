"""Parent-supplied transport boundary; deliberately contains no guessed routes."""

from typing import Protocol


class AgentAPI(Protocol):
    """Expected operations for an adapter implementing API_CONTRACT.md."""

    def pair(self, pairing_code: str) -> object: ...

    def heartbeat(self, paired_identity: object, capabilities: object) -> object: ...

    def claim_job(self, paired_identity: object) -> object | None: ...

    def get_file_grant(self, paired_identity: object, job_id: str) -> object: ...

    def submit_result(self, paired_identity: object, job_id: str, result: object) -> object: ...
