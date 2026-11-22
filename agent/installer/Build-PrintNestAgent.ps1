[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$ServerUrl,
    [string]$InnoCompilerPath,
    [string]$OutputDirectory,
    [switch]$StageOnly
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$AgentRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$RepoRoot = (Resolve-Path (Join-Path $AgentRoot '..')).Path
$BuildRoot = Join-Path $AgentRoot 'build'
$StageRoot = Join-Path $BuildRoot 'stage'
$DownloadRoot = Join-Path $BuildRoot 'downloads'
$NodeVersion = '24.22.3'
$NodeArchiveName = "node-v$NodeVersion-win-x64.zip"
$NodeArchiveUrl = "https://nodejs.org/download/release/v$NodeVersion/$NodeArchiveName"
$NodeArchiveSha256 = 'e612af99f626ab415ea225af6bce5c971feb448cb5cae250bb1c3fa50c5f7d9f'

if ($env:PROCESSOR_ARCHITECTURE -ne 'AMD64') { throw 'This installer target is Windows x64; run the build on an AMD64 Windows machine.' }

$parsedServerUrl = $null
if (-not [Uri]::TryCreate($ServerUrl, [UriKind]::Absolute, [ref]$parsedServerUrl) -or
    ($parsedServerUrl.Scheme -notin @('https', 'http'))) {
    throw 'ServerUrl must be a valid absolute HTTP or HTTPS URL.'
}

if (-not $OutputDirectory) { $OutputDirectory = Join-Path $AgentRoot 'release' }
$OutputDirectory = [IO.Path]::GetFullPath($OutputDirectory)
New-Item -ItemType Directory -Path $BuildRoot -Force | Out-Null
New-Item -ItemType Directory -Path $DownloadRoot -Force | Out-Null
New-Item -ItemType Directory -Path $OutputDirectory -Force | Out-Null

# Clear only the generated stage directory and verify it is contained in agent/build.
if (Test-Path -LiteralPath $StageRoot) {
    $resolvedBuildRoot = [IO.Path]::GetFullPath($BuildRoot).TrimEnd('\') + '\'
    $resolvedStageRoot = [IO.Path]::GetFullPath($StageRoot)
    if (-not $resolvedStageRoot.StartsWith($resolvedBuildRoot, [StringComparison]::OrdinalIgnoreCase)) {
        throw "Refusing to clean stage outside the agent build directory: $resolvedStageRoot"
    }
    Remove-Item -LiteralPath $resolvedStageRoot -Recurse -Force
}
New-Item -ItemType Directory -Path $StageRoot -Force | Out-Null

$agentPackage = Get-Content -LiteralPath (Join-Path $AgentRoot 'package.json') -Raw | ConvertFrom-Json
$lockPath = Join-Path $AgentRoot 'package-lock.json'
if (-not (Test-Path -LiteralPath $lockPath)) { throw 'agent/package-lock.json is required for a reproducible package.' }

Write-Host 'Restoring the locked agent dependencies...'
& npm.cmd ci --prefix $AgentRoot --omit=dev --ignore-scripts
if ($LASTEXITCODE -ne 0) { throw "npm ci for the agent failed with exit code $LASTEXITCODE." }

$Esbuild = Join-Path $RepoRoot 'client/node_modules/@esbuild/win32-x64/esbuild.exe'
if (-not (Test-Path -LiteralPath $Esbuild)) {
    Write-Host 'Restoring the locked workspace build tools...'
    & npm.cmd ci --prefix (Join-Path $RepoRoot 'client') --ignore-scripts
    if ($LASTEXITCODE -ne 0) { throw "npm ci for locked build tools failed with exit code $LASTEXITCODE." }
}
if (-not (Test-Path -LiteralPath $Esbuild)) { throw 'The locked esbuild executable was not found after npm ci.' }

$BundlePath = Join-Path $StageRoot 'PrintNestAgent.mjs'
Write-Host 'Bundling the agent and its JavaScript dependencies...'
$commonJsBridge = "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);"
& $Esbuild (Join-Path $AgentRoot 'agent.js') '--bundle' '--minify' '--format=esm' '--platform=node' '--target=node24' "--banner:js=$commonJsBridge" "--outfile=$BundlePath"
if ($LASTEXITCODE -ne 0) { throw "Agent bundling failed with exit code $LASTEXITCODE." }

$config = [ordered]@{
    serverUrl = $parsedServerUrl.AbsoluteUri.TrimEnd('/')
    shopToken = ''
    version = $agentPackage.version
    silentPrint = $true
    autoPrint = $true
    autoDeleteAfterPrint = $true
    sumatraPath = 'SumatraPDF.exe'
    uiPort = 4820
}
$configPath = Join-Path $StageRoot 'config.json'
$utf8NoBom = New-Object System.Text.UTF8Encoding -ArgumentList $false
[IO.File]::WriteAllText($configPath, ($config | ConvertTo-Json -Depth 4), $utf8NoBom)

if (-not (Test-Path -LiteralPath (Join-Path $DownloadRoot $NodeArchiveName))) {
    Write-Host "Downloading the pinned Node.js v$NodeVersion Windows x64 runtime..."
    Invoke-WebRequest -Uri $NodeArchiveUrl -OutFile (Join-Path $DownloadRoot $NodeArchiveName) -UseBasicParsing
}
$archivePath = Join-Path $DownloadRoot $NodeArchiveName
$actualHash = (Get-FileHash -LiteralPath $archivePath -Algorithm SHA256).Hash.ToLowerInvariant()
if ($actualHash -ne $NodeArchiveSha256) {
    Remove-Item -LiteralPath $archivePath -Force
    throw "Node.js archive SHA-256 verification failed. Expected $NodeArchiveSha256, got $actualHash."
}

$extractRoot = Join-Path $BuildRoot ("node-extract-" + [Guid]::NewGuid().ToString('N'))
try {
    Expand-Archive -LiteralPath $archivePath -DestinationPath $extractRoot -Force
    $runtimeSource = Join-Path $extractRoot "node-v$NodeVersion-win-x64"
    $nodeSource = Join-Path $runtimeSource 'node.exe'
    $nodeLicense = Join-Path $runtimeSource 'LICENSE'
    if (-not (Test-Path -LiteralPath $nodeSource)) { throw "Pinned Node.js archive is missing node.exe: $nodeSource" }
    if (-not (Test-Path -LiteralPath $nodeLicense)) { throw "Pinned Node.js archive is missing its LICENSE file." }
    Copy-Item -LiteralPath $nodeSource -Destination (Join-Path $StageRoot 'PrintNestRuntime.exe')
    Copy-Item -LiteralPath $nodeLicense -Destination (Join-Path $StageRoot 'Node-LICENSE.txt')
} finally {
    if (Test-Path -LiteralPath $extractRoot) { Remove-Item -LiteralPath $extractRoot -Recurse -Force }
}

Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'LaunchPrintNest.vbs') -Destination $StageRoot

# Include license texts for the locked production dependency tree bundled into the single app artifact.
# In PowerShell 5.1, ConvertFrom-Json throws if an object has an empty string key (""), which npm uses for the root package.
$lockRaw = (Get-Content -LiteralPath $lockPath -Raw) -replace '""\s*:', '"_root_":'
$lock = $lockRaw | ConvertFrom-Json
$licenseLines = [System.Collections.Generic.List[string]]::new()
$licenseLines.Add('PrintNest Agent bundled production dependency notices')
$licenseLines.Add('')
foreach ($property in $lock.packages.PSObject.Properties) {
    if (-not $property.Name.StartsWith('node_modules/')) { continue }
    if ($property.Value.dev -eq $true) { continue }
    $packageDirectory = Join-Path $AgentRoot ($property.Name -replace '/', '\')
    if (-not (Test-Path -LiteralPath $packageDirectory)) { continue }
    $licenseFile = Get-ChildItem -LiteralPath $packageDirectory -File | Where-Object { $_.Name -match '^(LICENSE|LICENCE|COPYING)(\.|$)' } | Select-Object -First 1
    $licenseName = if ($property.Value.license) { [string]$property.Value.license } else { 'License not declared in package lock' }
    $licenseLines.Add("`n===== $($property.Name) ($licenseName) =====")
    if ($licenseFile) { $licenseLines.Add((Get-Content -LiteralPath $licenseFile.FullName -Raw).Trim()) }
    else { $licenseLines.Add('No direct license text file was found in the locked package directory.') }
}
$licenseLines | Set-Content -LiteralPath (Join-Path $StageRoot 'THIRD-PARTY-NOTICES.txt') -Encoding UTF8

$runtime = Join-Path $StageRoot 'PrintNestRuntime.exe'
$runtimeVersion = (& $runtime '--version' | Out-String).Trim()
if ($LASTEXITCODE -ne 0 -or $runtimeVersion -ne "v$NodeVersion") {
    throw "Bundled runtime check failed. Expected v$NodeVersion, got '$runtimeVersion'."
}
$env:PRINTNEST_AGENT_HOME = $StageRoot
try {
    $startupOutput = (& $runtime $BundlePath '--self-test' 2>&1 | Out-String).Trim()
    if ($LASTEXITCODE -ne 0 -or $startupOutput -notmatch 'startup check passed') {
        throw "Bundled agent startup check failed: $startupOutput"
    }
} finally {
    Remove-Item Env:\PRINTNEST_AGENT_HOME -ErrorAction SilentlyContinue
}

$requiredFiles = @('PrintNestAgent.mjs', 'PrintNestRuntime.exe', 'Node-LICENSE.txt', 'config.json', 'LaunchPrintNest.vbs', 'THIRD-PARTY-NOTICES.txt')
foreach ($requiredFile in $requiredFiles) {
    $requiredPath = Join-Path $StageRoot $requiredFile
    if (-not (Test-Path -LiteralPath $requiredPath -PathType Leaf)) { throw "Required staged file is missing: $requiredFile" }
}
if (Get-ChildItem -LiteralPath $StageRoot -Recurse -File -Filter '*.js' | Select-Object -First 1) {
    throw 'Loose JavaScript source files were found in the stage; the installer must contain only the bundled app artifact.'
}

Write-Host "Staging validation passed: $StageRoot"
Write-Host "Node.js bundled: $runtimeVersion"
Write-Host 'SumatraPDF bundled: no (redistribution is intentionally excluded).'
if ($StageOnly) { return }

if (-not $InnoCompilerPath) {
    $compiler = Get-Command 'ISCC.exe' -ErrorAction SilentlyContinue
    if ($compiler) { $InnoCompilerPath = $compiler.Source }
    else {
        foreach ($candidate in @(
            (Join-Path $env:LOCALAPPDATA 'Programs/Inno Setup 6/ISCC.exe'),
            (Join-Path $env:ProgramFiles 'Inno Setup 6/ISCC.exe'),
            (Join-Path ${env:ProgramFiles(x86)} 'Inno Setup 6/ISCC.exe')
        )) {
            if (Test-Path -LiteralPath $candidate) { $InnoCompilerPath = $candidate; break }
        }
    }
}
if (-not $InnoCompilerPath -or -not (Test-Path -LiteralPath $InnoCompilerPath)) {
    throw "Inno Setup compiler (ISCC.exe) was not found. Staging passed; install Inno Setup 6 and rerun this script."
}

$setupScript = Join-Path $PSScriptRoot 'PrintNestAgent.iss'
$arguments = @("/DStageDir=$StageRoot", "/DOutputDir=$OutputDirectory", "/DAppVersion=$($agentPackage.version)", "/DServerUrl=$($parsedServerUrl.AbsoluteUri.TrimEnd('/'))", $setupScript)
Write-Host "Compiling installer with $InnoCompilerPath..."
& $InnoCompilerPath @arguments
if ($LASTEXITCODE -ne 0) { throw "Inno Setup compilation failed with exit code $LASTEXITCODE." }
$installerPath = Join-Path $OutputDirectory "PrintNestAgent-$($agentPackage.version)-x64-Setup.exe"
if (-not (Test-Path -LiteralPath $installerPath -PathType Leaf)) { throw "ISCC returned success but installer output is missing: $installerPath" }
$installerSize = (Get-Item -LiteralPath $installerPath).Length
Write-Host "Installer: $installerPath"
Write-Host ("Installer size: {0:N2} MB" -f ($installerSize / 1MB))
