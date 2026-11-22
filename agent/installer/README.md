# PrintNest Agent installer

This folder contains the Windows per-user installer source, repeatable staging script, hidden launcher, and install/start/uninstall test harness.

## Build a release

Build from the repository root on a Windows x64 machine with PowerShell 5.1 or later, Node/npm, internet access, and Inno Setup 6 installed. The server URL must be the production HTTPS endpoint; localhost URLs are rejected so a development server address cannot accidentally ship. The current installer target is Windows x64 only.

```powershell
.agentinstallerBuild-PrintNestAgent.ps1 -ServerUrl https://your-printnest-host.example
```

The script restores dependencies from lockfiles, builds one minified application bundle, downloads the pinned Node.js v24.22.3 Windows x64 archive, verifies its SHA-256, runs runtime and agent self-tests, clears and recreates `agent/build/stage`, then compiles the Inno Setup script. The installer is written to `agent/release/PrintNestAgent-<agent-version>-x64-Setup.exe` by default. Use `-OutputDirectory <path>` to choose another output directory. `-StageOnly` performs staging validation without compiling the setup executable.

The build-time esbuild tool is supplied by the locked client workspace dependency tree. If it is not present, the script restores the locked client dependencies. The staged install contains a minified `PrintNestAgent.mjs` bundle and `PrintNestRuntime.exe`; it does not contain the source tree or a `node_modules` directory. The bundled runtime is based on the official Node.js release archive and its license is included. Production dependency license texts are collected in `THIRD-PARTY-NOTICES.txt`.

## SumatraPDF

SumatraPDF is intentionally not downloaded or redistributed by this installer. The installer checks common installation locations and `PATH`, and displays a friendly notice if it is not found. The agent also checks the configured executable path, common per-user and machine installation paths, and `PATH` when a print job is submitted. Printing remains unavailable until the shop owner installs SumatraPDF from its [official download page](https://www.sumatrapdfreader.org/download-free-pdf-viewer). No SumatraPDF licensing or redistribution permission is assumed here.

## Install behavior

- Installs under the current user’s local Programs folder and does not request administrator privileges.
- Adds a Start Menu shortcut that opens the agent dashboard and starts the background agent if needed.
- Starts the background agent automatically at that user’s next Windows login.
- Uses a hidden Windows Script Host launcher so no terminal window or command is shown.
- Keeps the DPAPI credential outside the application directory. A normal upgrade keeps the existing pairing; full uninstall deletes the credential and installed job cache. Reinstall after uninstall requires pairing again.
- Does not install or alter customer, merchant, or server components.

## Installation and uninstall validation

After producing an installer on a clean Windows test account, run:

```powershell
.agentinstallerTest-PrintNestAgentInstaller.ps1 -InstallerPath .agenteleasePrintNestAgent-1.0.0-x64-Setup.exe
```

The test refuses to run if it finds an existing PrintNest installation, running PrintNest runtime, active local dashboard, or current-user DPAPI token. It silently installs to a temporary directory, verifies the bundled runtime and app self-test, checks that the background dashboard starts and startup registration exists, then uninstalls and verifies cleanup. It does not submit a print job.

The build and test harness do not claim hardware printing works. They do not print to a real printer.
