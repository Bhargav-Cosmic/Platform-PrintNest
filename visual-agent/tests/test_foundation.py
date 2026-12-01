import hashlib
import io
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from visual_agent.automation import (  # noqa: E402
    REQUIRED_CAPABILITIES,
    CapabilityConfirmation,
    PywinautoUIAInspector,
    SettingsSnapshot,
    VerifiedSetting,
    assess_submission,
    submit_job,
)
from visual_agent.config import ConfigurationError, load_config  # noqa: E402
from visual_agent.download import DownloadError, download_grant  # noqa: E402
from visual_agent.handlers import DocumentHandler, HandlerRegistry, build_default_registry  # noqa: E402
from visual_agent.ledger import JobLedger  # noqa: E402
from visual_agent.models import FileGrant, Job, JobResult, ResultCode, JobState  # noqa: E402
from visual_agent.processor import JobProcessor  # noqa: E402


class FoundationTests(unittest.TestCase):
    def test_config_requires_server_url_and_pairing_code(self):
        with self.assertRaises(ConfigurationError):
            load_config({})
        with self.assertRaises(ConfigurationError):
            load_config({"PRINTNEST_SERVER_URL": "https://printnest.example"})

        config = load_config({
            "PRINTNEST_SERVER_URL": "https://printnest.example/",
            "PRINTNEST_PAIRING_CODE": "local-secret",
        })
        self.assertEqual(config.server_url, "https://printnest.example")
        self.assertEqual(config.pairing_code, "local-secret")
        self.assertFalse(config.allow_submit)

    def test_config_rejects_plain_http_remote_server(self):
        with self.assertRaises(ConfigurationError):
            load_config({
                "PRINTNEST_SERVER_URL": "http://example.org",
                "PRINTNEST_PAIRING_CODE": "code",
            })

    def test_ledger_claim_is_idempotent(self):
        with tempfile.TemporaryDirectory() as directory:
            ledger = JobLedger(Path(directory) / "jobs.sqlite3")
            self.assertTrue(ledger.begin("job-1"))
            self.assertFalse(ledger.begin("job-1"))
            result = JobResult("job-1", JobState.READY_FOR_REVIEW, ResultCode.READY, "review only")
            ledger.record(result)
            self.assertEqual(ledger.get("job-1"), result)
            ledger.close()

    def test_handler_registry_normalizes_and_rejects_unsupported_extensions(self):
        registry = build_default_registry()
        self.assertEqual(registry.for_filename("sample.PDF").document_type, "pdf")
        with self.assertRaises(LookupError):
            registry.for_filename("sample.exe")

    def test_secure_download_checks_hash_and_extension(self):
        content = b"%PDF-1.7\nmock document"
        grant = FileGrant(
            url="https://files.example/doc.pdf",
            filename="doc.pdf",
            sha256=hashlib.sha256(content).hexdigest(),
            max_bytes=1024,
        )

        class Response(io.BytesIO):
            headers = {"Content-Length": str(len(content))}

            def geturl(self):
                return grant.url

            def __enter__(self):
                return self

            def __exit__(self, *_):
                self.close()

        with tempfile.TemporaryDirectory() as directory:
            with patch("visual_agent.download.urlopen", return_value=Response(content)):
                downloaded = download_grant(grant, {".pdf"}, Path(directory))
            self.assertEqual(downloaded.read_bytes(), content)
            self.assertEqual(downloaded.parent, Path(directory))

            bad_grant = FileGrant(
                url="https://files.example/doc.pdf",
                filename="../doc.pdf",
                sha256=grant.sha256,
                max_bytes=1024,
            )
            with self.assertRaises(DownloadError):
                download_grant(bad_grant, {".pdf"}, Path(directory))

    def test_download_rejects_http_and_digest_mismatch(self):
        grant = FileGrant(
            url="http://files.example/a.pdf",
            filename="a.pdf",
            sha256="0" * 64,
            max_bytes=32,
        )
        with tempfile.TemporaryDirectory() as directory:
            with self.assertRaises(DownloadError):
                download_grant(grant, {".pdf"}, Path(directory))

    def test_capability_and_settings_gate_never_submit_by_default(self):
        capabilities = CapabilityConfirmation(
            confirmed=True,
            capabilities=REQUIRED_CAPABILITIES,
            document_types=frozenset({"pdf"}),
        )
        settings = SettingsSnapshot((
            VerifiedSetting("paper", "A4", "A4", True),
            VerifiedSetting("copies", "1", "1", True),
        ))
        self.assertFalse(assess_submission(
            allow_submit=False,
            capabilities=capabilities,
            document_type="pdf",
            settings=settings,
            required_settings=("paper", "copies"),
        ))
        self.assertTrue(assess_submission(
            allow_submit=True,
            capabilities=capabilities,
            document_type="pdf",
            settings=settings,
            required_settings=("paper", "copies"),
        ))
        result = submit_job("job-safe", allow_submit=False, settings=settings)
        self.assertEqual(result.code, ResultCode.NOT_SUBMITTED)
        self.assertEqual(result.state, JobState.NOT_SUBMITTED)

    def test_unverified_or_unconfirmed_capabilities_fail_gate(self):
        settings = SettingsSnapshot((VerifiedSetting("paper", "A4", "Letter", False),))
        capabilities = CapabilityConfirmation(
            confirmed=False,
            capabilities=frozenset(),
            document_types=frozenset({"pdf"}),
        )
        self.assertFalse(assess_submission(
            allow_submit=True,
            capabilities=capabilities,
            document_type="pdf",
            settings=settings,
            required_settings=("paper",),
        ))

    def test_uia_setting_read_requires_one_visible_enabled_exact_match(self):
        class Control:
            def __init__(self, value, visible=True, enabled=True):
                self.value = value
                self.visible = visible
                self.enabled = enabled

            def is_visible(self):
                return self.visible

            def is_enabled(self):
                return self.enabled

            def get_value(self):
                return self.value

        class Window:
            def __init__(self, controls):
                self.controls = controls

            def descendants(self, auto_id):
                return self.controls.get(auto_id, [])

        snapshot = PywinautoUIAInspector.read_settings(
            Window({
                "paper": [Control("A4")],
                "copies": [Control("1"), Control("2")],
                "quality": [Control("High", visible=False)],
            }),
            {"paper": "A4", "copies": "1", "quality": "High", "duplex": "Off"},
        )
        self.assertFalse(snapshot.verifies(("paper", "copies", "quality", "duplex")))
        self.assertTrue(snapshot.settings[0].verified)
        self.assertFalse(snapshot.settings[1].verified)

    def test_processor_returns_review_only_and_deduplicates_job(self):
        content = b"%PDF-1.7\nmock document"
        grant = FileGrant(
            url="https://files.example/doc.pdf",
            filename="doc.pdf",
            sha256=hashlib.sha256(content).hexdigest(),
            max_bytes=1024,
        )
        job = Job("job-process", "pdf", grant)
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "doc.pdf"
            path.write_bytes(content)
            ledger = JobLedger(Path(directory) / "jobs.sqlite3")
            processor = JobProcessor(
                build_default_registry(),
                ledger,
                downloader=lambda *_args: path,
            )
            first = processor.process(job, Path(directory))
            second = processor.process(job, Path(directory))
            self.assertEqual(first.state, JobState.READY_FOR_REVIEW)
            self.assertEqual(second.code, ResultCode.DUPLICATE)
            self.assertEqual(ledger.get(job.job_id), first)
            ledger.close()


if __name__ == "__main__":
    unittest.main()
