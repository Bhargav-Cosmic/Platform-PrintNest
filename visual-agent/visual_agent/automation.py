"""Read-only UI Automation primitives and conservative submission gate."""

from dataclasses import dataclass
import os

from .models import JobResult, JobState, ResultCode


REQUIRED_CAPABILITIES = frozenset({
    "interactive_windows_desktop",
    "uia_inspection",
    "no_auto_submit",
})


@dataclass(frozen=True)
class CapabilityConfirmation:
    confirmed: bool
    capabilities: frozenset[str]
    document_types: frozenset[str]

    def supports(self, document_type):
        return (
            self.confirmed
            and REQUIRED_CAPABILITIES.issubset(self.capabilities)
            and document_type.lower() in self.document_types
        )


@dataclass(frozen=True)
class VerifiedSetting:
    name: str
    observed: str
    expected: str
    verified: bool


@dataclass(frozen=True)
class SettingsSnapshot:
    settings: tuple[VerifiedSetting, ...]

    def verifies(self, required_names):
        by_name = {}
        for setting in self.settings:
            if setting.name in by_name:
                return False
            by_name[setting.name] = setting
        return all(
            name in by_name
            and by_name[name].verified
            and bool(by_name[name].observed)
            and by_name[name].observed.strip() == by_name[name].expected.strip()
            for name in required_names
        )


def assess_submission(allow_submit, capabilities, document_type, settings, required_settings):
    """Report whether prerequisites are met; this function never submits."""
    return bool(
        allow_submit
        and capabilities.supports(document_type)
        and settings.verifies(required_settings)
    )


def submit_job(job_id, allow_submit, settings):
    """Intentionally non-operational: this foundation never clicks Print."""
    del allow_submit, settings
    return JobResult(
        job_id,
        JobState.NOT_SUBMITTED,
        ResultCode.NOT_SUBMITTED,
        "submission is not implemented; no print action was performed",
    )


def require_interactive_windows_desktop():
    if os.name != "nt":
        raise RuntimeError("visual automation requires Windows")
    import ctypes

    user32 = ctypes.windll.user32
    desktop = user32.OpenInputDesktop(0, False, 0x0100)
    if not desktop:
        raise RuntimeError("an interactive Windows desktop is required")
    user32.CloseDesktop(desktop)


class PywinautoUIAInspector:
    """UIA-only read access. No coordinate input or activation methods exist."""

    def connect(self, **criteria):
        require_interactive_windows_desktop()
        from pywinauto import Application

        return Application(backend="uia").connect(**criteria)

    @staticmethod
    def read_settings(window, expected_by_auto_id):
        """Read uniquely addressed, visible controls and verify exact expected values."""
        readings = []
        for auto_id, expected in expected_by_auto_id.items():
            matches = window.descendants(auto_id=auto_id)
            if len(matches) != 1:
                readings.append(VerifiedSetting(auto_id, "", str(expected), False))
                continue
            control = matches[0]
            if not control.is_visible() or not control.is_enabled():
                readings.append(VerifiedSetting(auto_id, "", str(expected), False))
                continue
            value_reader = getattr(control, "get_value", None)
            observed = value_reader() if callable(value_reader) else control.window_text()
            observed = str(observed).strip()
            expected_value = str(expected).strip()
            readings.append(VerifiedSetting(
                auto_id,
                observed,
                expected_value,
                bool(observed) and observed == expected_value,
            ))
        return SettingsSnapshot(tuple(readings))
