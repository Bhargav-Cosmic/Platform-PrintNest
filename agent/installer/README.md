# PrintNest Agent installer

This folder contains the Windows per-user installer source, repeatable staging script, hidden launcher, and install/start/uninstall test harness.

## Build a release

Build from the repository root on a Windows x64 machine with PowerShell 5.1 or later, Node/npm, internet access, and Inno Setup 6 installed. The server URL must be the production HTTPS endpoint; localhost URLs are rejected so a development server address cannot accidentally ship. The current installer target is Windows x64 only.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File agent/installer/Build-PrintNestAgent.ps1 -ServerUrl https://your-printnest-host.example
```

The script restores dependencies from lockfiles, builds one minified application bundle, downloads the pinned Node.js v24.22.3 Windows x64 archive and verifies its SHA-256, then downloads the official SumatraPDF 3.6.1 x64 release plus corresponding upstream source revision `16c59fd`. It verifies SHA-256 hashes, validates Sumatra's Authenticode signature, and requires the GPL/BSD license and attribution files before staging. It runs runtime and agent self-tests, clears and recreates `agent/build/stage`, then compiles the Inno Setup script. The installer is written to `agent/release/PrintNestAgent-<agent-version>-x64-Setup.exe` by default. Use `-OutputDirectory <path>` to choose another output directory. `-StageOnly` performs staging validation without compiling the setup executable.

The build-time esbuild tool is supplied by the locked client workspace dependency tree. If it is not present, the script restores the locked client dependencies. The staged install contains a minified `PrintNestAgent.mjs` bundle and `PrintNestRuntime.exe`; it does not contain the source tree or a `node_modules` directory. The bundled runtime is based on the official Node.js release archive and its license is included. Production dependency license texts are collected in `THIRD-PARTY-NOTICES.txt`.

The installer also compiles `agent/native/PrintNestPrinter.cs` with Windows UI Automation support and stages only the compiled helper. Shop admins can select one execution mode: Normal Print Agent submits silently in the background; Automated Print Agent opens the configured Sumatra print dialog and invokes its verified Print control through UI Automation. The automated mode requires the paired PC to be signed in with an unlocked interactive desktop. The server refuses to enable it unless that PC is connected on agent version 1.3.0 or later. This implementation uses UI Automation, not an AI vision model or blind screen coordinates.

## SumatraPDF

The installer includes the official, unmodified SumatraPDF 3.6.1 64-bit portable executable under `tools/SumatraPDF`. The official portable package is one self-contained executable, so it has no external DLL or utility dependency to install. The build downloads from the official SumatraPDF release host, verifies pinned SHA-256 hashes, and refuses to stage an executable without a valid Authenticode signature. It also includes the corresponding source archive from upstream revision `16c59fd`, `COPYING`, `COPYING.BSD`, `AUTHORS`, and a notice. This follows the upstream source tree's GPLv3 notice and its separate BSD notices; the installer does not imply that SumatraPDF is PrintNest's software. The agent resolves its bundled executable relative to the install folder, so shop owners do not need to install SumatraPDF separately.

This bundles the stable 3.6.1 release for consistent behavior. Printer driver behavior still varies between Windows PCs; packaging the renderer does not install the shop's printer driver or guarantee output on every device.

## Install behavior

- Installs under the current user’s local Programs folder and does not request administrator privileges.
- Adds a Start Menu shortcut that opens the agent dashboard and starts the background agent if needed.
- Starts the background agent automatically at that user’s next Windows login.
- Uses a hidden Windows Script Host launcher so no terminal window or command is shown.
- Keeps the DPAPI credential outside the application directory. A normal upgrade keeps the existing pairing. Uninstall removes the installed application and job cache but preserves the per-user DPAPI token; revoke pairing from the shop admin when the PC should lose access.
- Does not install or alter customer, merchant, or server components.

## Installation and uninstall validation

After producing an installer on a clean Windows test account, run:

```powershell
.agentinstallerTest-PrintNestAgentInstaller.ps1 -InstallerPath .agenteleasePrintNestAgent-1.0.0-x64-Setup.exe
```

The test refuses to run if it finds an existing PrintNest installation, running PrintNest runtime, active local dashboard, or current-user DPAPI token. It silently installs to a temporary directory, verifies the bundled runtime and app self-test, checks that the background dashboard starts and startup registration exists, writes a disposable credential marker to verify uninstall preserves credentials, then removes only that marker. It does not submit a print job.

The build and test harness do not claim hardware printing works. They do not print to a real printer.
