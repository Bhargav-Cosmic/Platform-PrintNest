# PrintNest Visual Agent foundation (Method B)

This is an isolated, Windows interactive-session automation foundation. It uses
pywinauto's **UI Automation (UIA) backend** for inspection, not fixed screen
coordinates. The current pipeline validates a granted file and stops at
`ready_for_review`. It does **not** implement an API transport, click a Print
control, submit a job, or claim that anything was physically printed.

## Requirements and configuration

* Windows 10/11, an unlocked interactive desktop session, and a visible target
  application. This is not a Windows service/session-0 automation design.
* Python 3.10+ for the foundation and tests. UI inspection additionally requires
  `pywinauto` (`python -m pip install -r visual-agent/requirements.txt` from the
  repository root). Dependencies are not installed by this repository change.
* Set both required values before launching: `PRINTNEST_SERVER_URL` and
  `PRINTNEST_PAIRING_CODE`. The URL must use HTTPS; loopback HTTP is allowed for
  local development only. Never put the pairing code in source control or logs.
* `PRINTNEST_ALLOW_SUBMIT` defaults to false. Setting it true does not enable
  submission: no submit implementation exists in this foundation.

The entry point only validates configuration:

```powershell
$env:PRINTNEST_SERVER_URL = "https://your-server.example"
$env:PRINTNEST_PAIRING_CODE = "<short-lived-pairing-code>"
Push-Location visual-agent
python -m visual_agent
Pop-Location
```

Run local mocked tests from the repository root without installing dependencies:

```powershell
python -m unittest discover -s visual-agent/tests -v
```

The core pipeline validates filename extension, HTTPS grant URL, bounded size,
SHA-256, and basic document signature. Supported initial handlers are PDF, PNG,
and JPEG. UIA setting inspection is read-only and requires exact expected values;
missing, ambiguous, hidden, disabled, or mismatching values are not verified.
Capability confirmation and verified required settings are prerequisites in the
submission-readiness gate, but readiness is not submission.

## API integration boundary

No backend routes or payloads are presumed. `API_CONTRACT.md` specifies the
pairing, heartbeat, job claim/lease, file grant, and submit-result semantics for
the parent server to implement. `visual_agent.api.AgentAPI` is only a typed
adapter boundary.

## Installer build recipe

The separate `installer/build_windows.ps1` builds a PyInstaller one-folder
configuration-preflight bundle under `visual-agent/dist/`. It does not edit or
invoke Method A installer/build files. Use a Windows build machine and install
`visual-agent/requirements-build.txt` in a dedicated build environment first.
The resulting executable is still only this non-printing foundation.

## Limitations

* Requires Windows and an interactive desktop; UIA behavior depends on the target
  application's accessible control tree and may change between application
  versions.
* No real printing, automatic submission, printer selection, or physical-output
  verification is implemented or claimed. No coordinate-based Print click exists.
* Capability confirmation and UIA readback are foundations only. A real submission
  feature requires separately reviewed, app-specific settings, explicit operator
  policy, and tests before implementation.
* API transport, pairing credential protection, job lease orchestration, and
  server-side idempotency remain parent integration work.
