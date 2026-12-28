[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$ServerUrl,
    [string]$InnoCompilerPath,
    [string]$OutputDirectory,
    [switch]$StageOnly,
    [switch]$Publish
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
$SumatraVersion = '3.6.1'
$SumatraArchiveName = "SumatraPDF-$SumatraVersion-64.zip"
$SumatraArchiveUrl = "https://www.sumatrapdfreader.org/dl/rel/$SumatraVersion/$SumatraArchiveName"
$SumatraArchiveSha256 = '98b33a518d42986856d225064b0cd2d3643ecf78cbf84ab873d26cc51877a544'
$SumatraExecutableSha256 = '719f689b34f47be8ca105ce8484948474dafde0e106bab599e4a89326070c3d0'
$SumatraSourceRevision = '16c59fd'
$SumatraSourceArchiveName = "sumatrapdf-$SumatraSourceRevision.zip"
$SumatraSourceArchiveUrl = "https://github.com/sumatrapdfreader/sumatrapdf/archive/$SumatraSourceRevision.zip"
$SumatraSourceArchiveSha256 = 'cba9278da178c37e73dd1b55ee6f3a1284307777ea75cc3be26daabdd121fde2'

if ($env:PROCESSOR_ARCHITECTURE -ne 'AMD64') { throw 'This installer target is Windows x64; run the build on an AMD64 Windows machine.' }

$parsedServerUrl = $null
if (-not [Uri]::TryCreate($ServerUrl, [UriKind]::Absolute, [ref]$parsedServerUrl) -or
    $parsedServerUrl.Scheme -ne 'https' -or
    $parsedServerUrl.IsLoopback) {
    throw 'Release ServerUrl must be an absolute HTTPS URL for a non-local host.'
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
$agentVersionDefine = "--define:__PRINTNEST_AGENT_VERSION__=\`"$($agentPackage.version)\`""
& $Esbuild (Join-Path $AgentRoot 'agent.js') '--bundle' '--minify' '--format=esm' '--platform=node' '--target=node24' $agentVersionDefine "--banner:js=$commonJsBridge" "--outfile=$BundlePath"
if ($LASTEXITCODE -ne 0) { throw "Agent bundling failed with exit code $LASTEXITCODE." }

$config = [ordered]@{
    serverUrl = $parsedServerUrl.AbsoluteUri.TrimEnd('/')
    shopToken = ''
    version = $agentPackage.version
    silentPrint = $true
    autoPrint = $true
    autoDeleteAfterPrint = $true
    execution_mode = 'normal'
    sumatraVersion = $SumatraVersion
    sumatraPath = 'tools/SumatraPDF/SumatraPDF.exe'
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

# Build the .NET Framework printer helper from its project. Keep the historical
# framework csc invocation as a fallback for older Windows build machines.
$nativeSource = Join-Path $AgentRoot 'native/PrintNestPrinter.cs'
$nativeProject = Join-Path $AgentRoot 'native/PrintNestPrinter.csproj'
$nativeBinDir = Join-Path $AgentRoot 'bin'
$nativeBinary = Join-Path $nativeBinDir 'PrintNestPrinter.exe'
$cscPath = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path -LiteralPath $nativeSource)) { throw 'PrintNestPrinter.cs is missing.' }
New-Item -ItemType Directory -Path $nativeBinDir -Force | Out-Null
$dotnet = Get-Command 'dotnet.exe' -ErrorAction SilentlyContinue
$nativeBuildSucceeded = $false
if ((Test-Path -LiteralPath $nativeProject) -and $dotnet) {
    Write-Host 'Building PrintNestPrinter.csproj with dotnet...'
    & $dotnet.Source build $nativeProject --configuration Release --output $nativeBinDir --verbosity minimal
    if ($LASTEXITCODE -eq 0 -and (Test-Path -LiteralPath $nativeBinary -PathType Leaf)) {
        $nativeBuildSucceeded = $true
    } else {
        Write-Warning 'dotnet build failed; trying the legacy .NET Framework csc fallback.'
    }
}
if (-not $nativeBuildSucceeded -and (Test-Path -LiteralPath $cscPath)) {
    $fwDir = Split-Path -Parent $cscPath
    $wmDir = Join-Path $env:WINDIR 'System32\WinMetadata'
    $sysRun = Get-ChildItem (Join-Path $env:WINDIR 'Microsoft.NET') -Filter 'System.Runtime.dll' -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty FullName
    if (-not $sysRun -or -not (Test-Path -LiteralPath (Join-Path $wmDir 'Windows.Data.winmd'))) {
        throw 'Required .NET Framework or Windows Runtime metadata references were not found for the legacy compiler.'
    }
    & $cscPath /nologo /target:exe /optimize+ /platform:anycpu `
        "/out:$nativeBinary" `
        "/reference:$fwDir\System.Drawing.dll" `
        "/reference:$fwDir\System.Management.dll" `
        "/reference:$fwDir\System.Xml.dll" `
        "/reference:$fwDir\WPF\System.Printing.dll" `
        "/reference:$fwDir\WPF\ReachFramework.dll" `
        "/reference:$fwDir\UIAutomationClient.dll" `
        "/reference:$fwDir\UIAutomationTypes.dll" `
        "/reference:$fwDir\System.Runtime.WindowsRuntime.dll" `
        "/reference:$sysRun" `
        "/reference:$wmDir\Windows.Foundation.winmd" `
        "/reference:$wmDir\Windows.Storage.winmd" `
        "/reference:$wmDir\Windows.Data.winmd" `
        $nativeSource
    if ($LASTEXITCODE -ne 0) { throw 'Compilation of PrintNestPrinter.cs failed with both configured build paths.' }
    $nativeBuildSucceeded = $true
}
if (-not $nativeBuildSucceeded) { throw 'Neither dotnet build nor the legacy csc fallback could build PrintNestPrinter.' }
if (Test-Path -LiteralPath $nativeBinary -PathType Leaf) {
    $stageBinDir = Join-Path $StageRoot 'bin'
    New-Item -ItemType Directory -Path $stageBinDir -Force | Out-Null
    Copy-Item -LiteralPath $nativeBinary -Destination (Join-Path $stageBinDir 'PrintNestPrinter.exe') -Force
    $nativeCheck = (& (Join-Path $stageBinDir 'PrintNestPrinter.exe') '--self-test' 2>&1 | Out-String).Trim()
    if ($LASTEXITCODE -ne 0 -or $nativeCheck -notmatch '"ok":true') {
        throw "PrintNestPrinter.exe self-test failed: $nativeCheck"
    }
    if ($nativeCheck -notmatch '"named-mutex"') { throw 'The compiled printer helper is missing named-mutex support.' }
    $automationProbeOut = Join-Path $StageRoot 'automation-probe.stdout'
    $automationProbeErr = Join-Path $StageRoot 'automation-probe.stderr'
    $automationProbeProcess = Start-Process -FilePath (Join-Path $stageBinDir 'PrintNestPrinter.exe') -ArgumentList @('--automate-print-dialog', '--pid', '0', '--printer', '__printnest_capability_probe__') -WorkingDirectory $StageRoot -WindowStyle Hidden -Wait -PassThru -RedirectStandardOutput $automationProbeOut -RedirectStandardError $automationProbeErr
    $automationProbe = ((Get-Content -LiteralPath $automationProbeOut -Raw -ErrorAction SilentlyContinue) + (Get-Content -LiteralPath $automationProbeErr -Raw -ErrorAction SilentlyContinue)).Trim()
    Remove-Item -LiteralPath $automationProbeOut, $automationProbeErr -Force -ErrorAction SilentlyContinue
    if ($automationProbe -notmatch '"code":"INVALID_ARGUMENTS"') {
        throw "Staged PrintNestPrinter.exe does not include the UI Automation command. Rebuild it from agent/native/PrintNestPrinter.cs. Output: $automationProbe"
    }
    $capabilityProbe = (& (Join-Path $stageBinDir 'PrintNestPrinter.exe') '--capabilities' 2>&1 | Out-String).Trim()
    if ($LASTEXITCODE -ne 0 -or $capabilityProbe -notmatch '"desktop_unlocked":(true|false)') {
        throw "Staged PrintNestPrinter.exe does not include desktop capability reporting. Output: $capabilityProbe"
    }
    $spoolerProbeOut = Join-Path $StageRoot 'spooler-probe.stdout'
    $spoolerProbeErr = Join-Path $StageRoot 'spooler-probe.stderr'
    $spoolerProbeProcess = Start-Process -FilePath (Join-Path $stageBinDir 'PrintNestPrinter.exe') -ArgumentList @('--poll-job', '--printer', '__printnest_probe__', '--job-id', '0') -WorkingDirectory $StageRoot -WindowStyle Hidden -Wait -PassThru -RedirectStandardOutput $spoolerProbeOut -RedirectStandardError $spoolerProbeErr
    $spoolerProbe = ((Get-Content -LiteralPath $spoolerProbeOut -Raw -ErrorAction SilentlyContinue) + (Get-Content -LiteralPath $spoolerProbeErr -Raw -ErrorAction SilentlyContinue)).Trim()
    Remove-Item -LiteralPath $spoolerProbeOut, $spoolerProbeErr -Force -ErrorAction SilentlyContinue
    if ($spoolerProbe -notmatch '"code":"INVALID_ARGUMENTS"') {
        throw "Staged PrintNestPrinter.exe does not include spooler polling. Output: $spoolerProbe"
    }
}

# Bundle the official stable SumatraPDF x64 package and its exact corresponding source.
# The executable is checked for a valid Authenticode signature before it can enter the installer.
foreach ($download in @(
    @{ Name = $SumatraArchiveName; Url = $SumatraArchiveUrl },
    @{ Name = $SumatraSourceArchiveName; Url = $SumatraSourceArchiveUrl }
)) {
    $destination = Join-Path $DownloadRoot $download.Name
    if (-not (Test-Path -LiteralPath $destination)) {
        Write-Host "Downloading official SumatraPDF package material: $($download.Name)"
        Invoke-WebRequest -Uri $download.Url -OutFile $destination -UseBasicParsing
    }
}
foreach ($verification in @(
    @{ Name = $SumatraArchiveName; Sha256 = $SumatraArchiveSha256 },
    @{ Name = $SumatraSourceArchiveName; Sha256 = $SumatraSourceArchiveSha256 }
)) {
    $downloadPath = Join-Path $DownloadRoot $verification.Name
    $actualSha256 = (Get-FileHash -LiteralPath $downloadPath -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($actualSha256 -ne $verification.Sha256) {
        Remove-Item -LiteralPath $downloadPath -Force
        throw "Sumatra package SHA-256 verification failed for $($verification.Name). Expected $($verification.Sha256), got $actualSha256."
    }
}

$sumatraExtractRoot = Join-Path $BuildRoot ("sumatra-extract-" + [Guid]::NewGuid().ToString('N'))
try {
    Expand-Archive -LiteralPath (Join-Path $DownloadRoot $SumatraArchiveName) -DestinationPath $sumatraExtractRoot -Force
    $sumatraExecutable = Get-ChildItem -LiteralPath $sumatraExtractRoot -Recurse -File -Filter "SumatraPDF-$SumatraVersion-64.exe" | Select-Object -First 1
    if (-not $sumatraExecutable) { throw 'Official SumatraPDF archive does not contain SumatraPDF.exe.' }
    $sumatraExecutableHash = (Get-FileHash -LiteralPath $sumatraExecutable.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($sumatraExecutableHash -ne $SumatraExecutableSha256) { throw 'The SumatraPDF executable hash does not match the pinned official binary.' }
    $signature = Get-AuthenticodeSignature -LiteralPath $sumatraExecutable.FullName
    if ($signature.Status -ne 'Valid') { throw "SumatraPDF Authenticode signature is not valid ($($signature.Status)); refusing to bundle it." }
    $sumatraStage = Join-Path $StageRoot 'tools/SumatraPDF'
    New-Item -ItemType Directory -Path $sumatraStage -Force | Out-Null
    Copy-Item -LiteralPath $sumatraExecutable.FullName -Destination (Join-Path $sumatraStage 'SumatraPDF.exe')

    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $sourceZip = [System.IO.Compression.ZipFile]::OpenRead((Join-Path $DownloadRoot $SumatraSourceArchiveName))
    try {
        $sourceRootPrefix = ($sourceZip.Entries | Where-Object { $_.FullName -match '^[^/]+/COPYING$' } | Select-Object -First 1).FullName -replace 'COPYING$', ''
        if (-not $sourceRootPrefix) { throw 'Corresponding SumatraPDF source archive root was not found.' }
        foreach ($noticeFile in @('COPYING', 'COPYING.BSD', 'AUTHORS')) {
            $entry = $sourceZip.GetEntry("$sourceRootPrefix$noticeFile")
            if (-not $entry) { throw "SumatraPDF source archive is missing required license/attribution file $noticeFile." }
            $targetPath = Join-Path $StageRoot "tools/SumatraPDF-$noticeFile.txt"
            $inputStream = $entry.Open()
            try {
                $outputStream = [IO.File]::Create($targetPath)
                try { $inputStream.CopyTo($outputStream) } finally { $outputStream.Dispose() }
            } finally { $inputStream.Dispose() }
        }
    } finally { $sourceZip.Dispose() }
    $sumatraSourceDestination = Join-Path $StageRoot "tools/SumatraPDF-source-$SumatraVersion.zip"
    # Repack the verified official source zip using Store (NoCompression) so Inno Setup's
    # solid LZMA2 ultra64 stream compresses all source files directly under GitHub's 100 MB limit.
    $storeExtractDir = Join-Path $sumatraExtractRoot 'source_repack'
    [System.IO.Compression.ZipFile]::ExtractToDirectory((Join-Path $DownloadRoot $SumatraSourceArchiveName), $storeExtractDir)
    if (Test-Path -LiteralPath $sumatraSourceDestination) { Remove-Item -LiteralPath $sumatraSourceDestination -Force }
    [System.IO.Compression.ZipFile]::CreateFromDirectory($storeExtractDir, $sumatraSourceDestination, [System.IO.Compression.CompressionLevel]::NoCompression, $false)
    @(
        "SumatraPDF $SumatraVersion (x64) from official upstream release archive.",
        "Corresponding source revision: https://github.com/sumatrapdfreader/sumatrapdf/tree/$SumatraSourceRevision",
        'License: GNU GPL version 3; some components carry separate BSD terms.',
        'Corresponding source archive, COPYING, COPYING.BSD, and AUTHORS are included under tools/.',
        'PrintNest distributes SumatraPDF without modifications and does not claim ownership.'
    ) | Set-Content -LiteralPath (Join-Path $StageRoot 'tools/SumatraPDF-NOTICE.txt') -Encoding UTF8
} finally {
    if (Test-Path -LiteralPath $sumatraExtractRoot) { Remove-Item -LiteralPath $sumatraExtractRoot -Recurse -Force }
}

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

$requiredFiles = @('PrintNestAgent.mjs', 'PrintNestRuntime.exe', 'Node-LICENSE.txt', 'config.json', 'LaunchPrintNest.vbs', 'THIRD-PARTY-NOTICES.txt', 'bin/PrintNestPrinter.exe', 'tools/SumatraPDF/SumatraPDF.exe', "tools/SumatraPDF-source-$SumatraVersion.zip", 'tools/SumatraPDF-COPYING.txt', 'tools/SumatraPDF-COPYING.BSD.txt')
foreach ($requiredFile in $requiredFiles) {
    $requiredPath = Join-Path $StageRoot $requiredFile
    if (-not (Test-Path -LiteralPath $requiredPath -PathType Leaf)) { throw "Required staged file is missing: $requiredFile" }
}
# The signed, hash-pinned official portable executable is validated above. Do not
# invoke a printer-list command here: Sumatra's CLI may open a UI on some systems.
if (Get-ChildItem -LiteralPath $StageRoot -Recurse -File -Filter '*.js' | Select-Object -First 1) {
    throw 'Loose JavaScript source files were found in the stage; the installer must contain only the bundled app artifact.'
}

Write-Host "Staging validation passed: $StageRoot"
Write-Host "Node.js bundled: $runtimeVersion"
Write-Host "SumatraPDF bundled: $SumatraVersion x64 with corresponding source and license notices."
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
$installerSha256 = (Get-FileHash -LiteralPath $installerPath -Algorithm SHA256).Hash.ToLowerInvariant()
Write-Host "Installer: $installerPath"
Write-Host ("Installer size: {0:N2} MB" -f ($installerSize / 1MB))
Write-Host "Installer SHA-256: $installerSha256"

$signScript = Join-Path $PSScriptRoot 'Sign-UpdateManifest.mjs'
$signingKey = Join-Path $PSScriptRoot '.update-signing-key.pem'
$manifestOut = Join-Path $OutputDirectory 'update-manifest.json'
if ((Test-Path -LiteralPath $signScript) -and ((Test-Path -LiteralPath $signingKey) -or $env:PRINTNEST_UPDATE_SIGNING_KEY)) {
    & $runtime $signScript $installerPath $agentPackage.version $manifestOut
    if ($LASTEXITCODE -ne 0) { throw "Signed update manifest generation failed with exit code $LASTEXITCODE." }
}

if ($Publish) {
    $serverDownloads = Join-Path $RepoRoot 'server/public/downloads'
    New-Item -ItemType Directory -Path $serverDownloads -Force | Out-Null
    Copy-Item -LiteralPath $installerPath -Destination (Join-Path $serverDownloads 'PrintNest-Agent-Setup.exe') -Force
    if (Test-Path -LiteralPath $manifestOut) {
        Copy-Item -LiteralPath $manifestOut -Destination (Join-Path $serverDownloads 'update-manifest.json') -Force
    }
    Write-Host "Published installer and signed manifest to $serverDownloads"
}
