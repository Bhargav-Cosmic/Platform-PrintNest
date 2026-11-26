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

if (Test-Path -LiteralPath $uninstallKey) { throw 'An existing PrintNest Agent installation was found. Run this validation only on a clean Windows test account.' }
if (Test-Path -LiteralPath $credentialPath) { throw 'A PrintNest DPAPI credential exists for this Windows user; refusing an uninstall test that would remove it.' }
if (Get-Process -Name 'PrintNestRuntime' -ErrorAction SilentlyContinue) { throw 'A PrintNest runtime is already running; refusing to interfere with it.' }
try { Invoke-RestMethod 'http://127.0.0.1:4820/api/status' -TimeoutSec 1 | Out-Null; throw 'Port 4820 is already serving an agent; refusing to interfere with it.' } catch {
    if ($_.Exception.Message -like '*already serving*') { throw }
}

try {
    Write-Host 'Installing into a temporary per-user directory...'
    $arguments = @('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', "/DIR=$installDir")
    $installerProcess = Start-Process -FilePath $InstallerPath -ArgumentList $arguments -Wait -PassThru
    if ($installerProcess.ExitCode -ne 0) { throw "Installer exited with code $($installerProcess.ExitCode)." }

    $requiredFiles = @('PrintNestRuntime.exe', 'PrintNestAgent.mjs', 'LaunchPrintNest.vbs', 'config.json', 'Node-LICENSE.txt', 'THIRD-PARTY-NOTICES.txt', 'tools/SumatraPDF/SumatraPDF.exe', 'tools/SumatraPDF-source-3.6.1.zip', 'tools/SumatraPDF-COPYING.txt', 'tools/SumatraPDF-COPYING.BSD.txt')
    foreach ($name in $requiredFiles) {
        if (-not (Test-Path -LiteralPath (Join-Path $installDir $name) -PathType Leaf)) { throw "Installed file is missing: $name" }
    }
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

    Write-Host 'Starting the installed agent in the background and checking its local status endpoint...'
    $wscript = Join-Path $env:WINDIR 'System32/wscript.exe'
    $launcher = Join-Path $installDir 'LaunchPrintNest.vbs'
    Start-Process -FilePath $wscript -ArgumentList @("`"$launcher`"", 'background') -WindowStyle Hidden
    $deadline = (Get-Date).AddSeconds(20)
    $status = $null
    while ((Get-Date) -lt $deadline) {
        try { $status = Invoke-RestMethod 'http://127.0.0.1:4820/api/status' -TimeoutSec 2; break } catch { Start-Sleep -Milliseconds 400 }
    }
    if (-not $status -or -not $status.success) { throw 'Installed agent did not start its local status endpoint within 20 seconds.' }
    $agentStarted = $true
    if (-not (Test-Path -LiteralPath $uninstallKey)) { throw 'The per-user uninstaller registration was not created.' }
    $runValue = (Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -Name 'PrintNest Agent' -ErrorAction Stop).'PrintNest Agent'
    if ($runValue -notmatch 'LaunchPrintNest.vbs') { throw 'Automatic startup registration is missing.' }
    Write-Host 'Install, bundled runtime, agent startup, status endpoint, and automatic startup checks passed.'

    Stop-Process -Name 'PrintNestRuntime' -Force -ErrorAction SilentlyContinue
    $agentStarted = $false
    $uninstaller = Join-Path $installDir 'unins000.exe'
    if (-not (Test-Path -LiteralPath $uninstaller)) { throw 'Uninstaller executable is missing.' }
    $uninstallProcess = Start-Process -FilePath $uninstaller -ArgumentList @('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART') -Wait -PassThru
    if ($uninstallProcess.ExitCode -ne 0) { throw "Uninstaller exited with code $($uninstallProcess.ExitCode)." }
    if (Test-Path -LiteralPath $installDir) { throw 'Uninstall left the installation directory behind.' }
    if (Test-Path -LiteralPath $uninstallKey) { throw 'Uninstall registration was not removed.' }
    $runKey = Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -ErrorAction SilentlyContinue
    if ($runKey -and $runKey.PSObject.Properties.Name -contains 'PrintNest Agent') { throw 'Automatic startup registration was not removed.' }
    if (Test-Path -LiteralPath $credentialPath) { throw 'Uninstall left an agent DPAPI credential behind.' }
    Write-Host 'Uninstall and cleanup checks passed.'
} finally {
    if ($agentStarted) { Stop-Process -Name 'PrintNestRuntime' -Force -ErrorAction SilentlyContinue }
    if ((Test-Path -LiteralPath $installDir) -and (Test-Path -LiteralPath (Join-Path $installDir 'unins000.exe'))) {
        Start-Process -FilePath (Join-Path $installDir 'unins000.exe') -ArgumentList @('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART') -Wait -ErrorAction SilentlyContinue | Out-Null
    }
}
