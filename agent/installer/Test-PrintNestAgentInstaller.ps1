[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$InstallerPath
)

$ErrorActionPreference = 'Stop'
$InstallerPath = (Resolve-Path -LiteralPath $InstallerPath).Path
$appId = '{AA5F5E78-2D2A-49D4-B760-6ED80AB1A12C}_is1'
$uninstallKey = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\$appId"
$credentialPath = Join-Path $env:APPDATA 'PrintNest/agent-token.dpapi'
$installDir = Join-Path $env:TEMP ("PrintNestAgent-InstallTest-" + [Guid]::NewGuid().ToString('N'))
$testServerUrl = 'http://127.0.0.1:1'
$installerProcess = $null
$agentStarted = $false
$credentialTestMarkerCreated = $false
$credentialExisted = Test-Path -LiteralPath $credentialPath
$credentialHashBefore = if ($credentialExisted) { (Get-FileHash -LiteralPath $credentialPath -Algorithm SHA256).Hash } else { $null }

function Invoke-CapturedProcess {
    param([string]$FilePath, [string[]]$Arguments)
    $probeId = [Guid]::NewGuid().ToString('N')
    $stdoutPath = Join-Path $env:TEMP "printnest-probe-$probeId.stdout"
    $stderrPath = Join-Path $env:TEMP "printnest-probe-$probeId.stderr"
    try {
        $process = Start-Process -FilePath $FilePath -ArgumentList $Arguments -WindowStyle Hidden -Wait -PassThru -RedirectStandardOutput $stdoutPath -RedirectStandardError $stderrPath
        return ((Get-Content -LiteralPath $stdoutPath -Raw -ErrorAction SilentlyContinue) + (Get-Content -LiteralPath $stderrPath -Raw -ErrorAction SilentlyContinue)).Trim()
    } finally {
        Remove-Item -LiteralPath $stdoutPath, $stderrPath -Force -ErrorAction SilentlyContinue
    }
}

if (Test-Path -LiteralPath $uninstallKey) { throw 'An existing PrintNest Agent installation was found. Run this validation only on a clean Windows test account.' }
if (Get-Process -Name 'PrintNestRuntime' -ErrorAction SilentlyContinue) { throw 'A PrintNest runtime is already running; refusing to interfere with it.' }

try {
    Write-Host 'Installing into a temporary per-user directory...'
    $arguments = @('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', "/DIR=$installDir")
    $installerProcess = Start-Process -FilePath $InstallerPath -ArgumentList $arguments -Wait -PassThru
    if ($installerProcess.ExitCode -ne 0) { throw "Installer exited with code $($installerProcess.ExitCode)." }

    $requiredFiles = @('PrintNestRuntime.exe', 'PrintNestAgent.mjs', 'LaunchPrintNest.vbs', 'config.json', 'Node-LICENSE.txt', 'THIRD-PARTY-NOTICES.txt', 'bin/PrintNestPrinter.exe', 'tools/SumatraPDF/SumatraPDF.exe', 'tools/SumatraPDF-source-3.6.1.zip', 'tools/SumatraPDF-COPYING.txt', 'tools/SumatraPDF-COPYING.BSD.txt')
    foreach ($name in $requiredFiles) {
        if (-not (Test-Path -LiteralPath (Join-Path $installDir $name) -PathType Leaf)) { throw "Installed file is missing: $name" }
    }
    $automationProbe = Invoke-CapturedProcess (Join-Path $installDir 'bin/PrintNestPrinter.exe') @('--automate-print-dialog', '--pid', '0', '--printer', '__printnest_capability_probe__')
    if ($automationProbe -notmatch '"code":"INVALID_ARGUMENTS"') { throw "Installed UI Automation helper is missing the interactive dialog command: $automationProbe" }
    $helperSelfTest = (& (Join-Path $installDir 'bin/PrintNestPrinter.exe') '--self-test' 2>&1 | Out-String).Trim()
    if ($LASTEXITCODE -ne 0 -or $helperSelfTest -notmatch '"named-mutex"') { throw "Installed helper lacks required mutex/spooler features: $helperSelfTest" }
    $capabilityProbe = (& (Join-Path $installDir 'bin/PrintNestPrinter.exe') '--capabilities' 2>&1 | Out-String).Trim()
    if ($LASTEXITCODE -ne 0 -or $capabilityProbe -notmatch '"desktop_unlocked":(true|false)') { throw "Installed helper capability check failed: $capabilityProbe" }
    $spoolerProbe = Invoke-CapturedProcess (Join-Path $installDir 'bin/PrintNestPrinter.exe') @('--poll-job', '--printer', '__printnest_probe__', '--job-id', '0')
    if ($spoolerProbe -notmatch '"code":"INVALID_ARGUMENTS"') { throw "Installed helper is missing spooler polling: $spoolerProbe" }
    if (Get-ChildItem -LiteralPath $installDir -Recurse -File -Filter '*.js' | Select-Object -First 1) {
        throw 'Loose JavaScript source files are present in the installation.'
    }

    $runtime = Join-Path $installDir 'PrintNestRuntime.exe'
    $runtimeVersion = (& $runtime '--version' | Out-String).Trim()
    if ($LASTEXITCODE -ne 0 -or $runtimeVersion -ne 'v24.22.3') { throw "Installed runtime version check failed: $runtimeVersion" }
    $env:PRINTNEST_AGENT_HOME = $installDir
    try {
        $startupOutput = (& $runtime (Join-Path $installDir 'PrintNestAgent.mjs') '--self-test' 2>&1 | Out-String).Trim()
        if ($LASTEXITCODE -ne 0 -or $startupOutput -notmatch 'startup check passed') { throw "Installed agent self-test failed: $startupOutput" }
    } finally { Remove-Item Env:\PRINTNEST_AGENT_HOME -ErrorAction SilentlyContinue }

    $configPath = Join-Path $installDir 'config.json'
    $testConfig = Get-Content -LiteralPath $configPath -Raw | ConvertFrom-Json
    $testConfig.serverUrl = $testServerUrl
    $utf8NoBom = New-Object System.Text.UTF8Encoding -ArgumentList $false
    [IO.File]::WriteAllText($configPath, ($testConfig | ConvertTo-Json -Depth 6), $utf8NoBom)

    Write-Host 'Starting the installed agent in the background and verifying headless runtime stability...'
    $wscript = Join-Path $env:WINDIR 'System32/wscript.exe'
    $launcher = Join-Path $installDir 'LaunchPrintNest.vbs'
    Start-Process -FilePath $wscript -ArgumentList @("`"$launcher`"", 'background') -WindowStyle Hidden
    $deadline = (Get-Date).AddSeconds(15)
    $running = $false
    while ((Get-Date) -lt $deadline) {
        Start-Sleep -Milliseconds 500
        if (Get-Process -Name 'PrintNestRuntime' -ErrorAction SilentlyContinue) {
            $running = $true
            break
        }
    }
    if (-not $running) { throw 'Installed agent process did not start within 15 seconds.' }
    Start-Sleep -Seconds 2
    if (-not (Get-Process -Name 'PrintNestRuntime' -ErrorAction SilentlyContinue)) { throw 'Installed agent exited prematurely.' }
    $agentStarted = $true
    if (-not (Test-Path -LiteralPath $uninstallKey)) { throw 'The per-user uninstaller registration was not created.' }
    $runValue = (Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -Name 'PrintNest Agent' -ErrorAction Stop).'PrintNest Agent'
    if ($runValue -notmatch 'LaunchPrintNest.vbs') { throw 'Automatic startup registration is missing.' }
    Write-Host 'Install, bundled runtime, headless startup, and automatic startup checks passed.'

    Stop-Process -Name 'PrintNestRuntime' -Force -ErrorAction SilentlyContinue
    $agentStarted = $false
    $uninstaller = Join-Path $installDir 'unins000.exe'
    if (-not (Test-Path -LiteralPath $uninstaller)) { throw 'Uninstaller executable is missing.' }
    if (-not $credentialExisted) {
        New-Item -ItemType Directory -Path (Split-Path -Parent $credentialPath) -Force | Out-Null
        [IO.File]::WriteAllText($credentialPath, 'PrintNest installer uninstall preservation test marker')
        $credentialTestMarkerCreated = $true
    }
    $uninstallProcess = Start-Process -FilePath $uninstaller -ArgumentList @('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART') -Wait -PassThru
    if ($uninstallProcess.ExitCode -ne 0) { throw "Uninstaller exited with code $($uninstallProcess.ExitCode)." }
    if (Test-Path -LiteralPath $installDir) { throw 'Uninstall left the installation directory behind.' }
    if (Test-Path -LiteralPath $uninstallKey) { throw 'Uninstall registration was not removed.' }
    $runKey = Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -ErrorAction SilentlyContinue
    if ($runKey -and $runKey.PSObject.Properties.Name -contains 'PrintNest Agent') { throw 'Automatic startup registration was not removed.' }
    if ($credentialExisted) {
        if (-not (Test-Path -LiteralPath $credentialPath) -or (Get-FileHash -LiteralPath $credentialPath -Algorithm SHA256).Hash -ne $credentialHashBefore) {
            throw 'Uninstall changed or removed the existing per-user credential.'
        }
    } elseif (-not (Test-Path -LiteralPath $credentialPath) -or (Get-Content -LiteralPath $credentialPath -Raw) -ne 'PrintNest installer uninstall preservation test marker') {
        throw 'Uninstall failed to preserve the per-user credential test marker.'
    }
    Write-Host 'Uninstall, startup cleanup, and DPAPI credential preservation checks passed.'
} finally {
    if ($agentStarted) { Stop-Process -Name 'PrintNestRuntime' -Force -ErrorAction SilentlyContinue }
    if ($credentialTestMarkerCreated -and (Test-Path -LiteralPath $credentialPath)) {
        Remove-Item -LiteralPath $credentialPath -Force
        Remove-Item -LiteralPath (Split-Path -Parent $credentialPath) -Force -ErrorAction SilentlyContinue
    }
    if ((Test-Path -LiteralPath $installDir) -and (Test-Path -LiteralPath (Join-Path $installDir 'unins000.exe'))) {
        Start-Process -FilePath (Join-Path $installDir 'unins000.exe') -ArgumentList @('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART') -Wait -ErrorAction SilentlyContinue | Out-Null
    }
}
