param(
    [string]$Python = "python"
)

$ErrorActionPreference = "Stop"
$AgentDir = Split-Path -Parent $PSScriptRoot
$RepoRoot = Split-Path -Parent $AgentDir

if (-not $IsWindows -and $env:OS -ne "Windows_NT") {
    throw "This bundle recipe must run on Windows."
}

& $Python -c "import PyInstaller" 2>$null
if ($LASTEXITCODE -ne 0) {
    throw "PyInstaller is missing. Install visual-agent/requirements-build.txt in the build environment."
}

$EntryPoint = Join-Path $AgentDir "launcher.py"
$AgentDesktopBin = Join-Path $AgentDir "bin\agent-desktop.exe"
$OutputDir = Join-Path $RepoRoot "server\public\downloads"
$WorkDir = Join-Path $AgentDir "build"

if (-not (Test-Path $AgentDesktopBin)) {
    throw "Missing agent-desktop binary at $AgentDesktopBin."
}

Push-Location $RepoRoot
try {
    & $Python -m PyInstaller --noconfirm --clean --onefile --windowed `
        --name PrintNest-MethodB-Agent `
        --paths $AgentDir `
        --add-binary "$AgentDesktopBin;bin" `
        --collect-all certifi `
        --hidden-import pywinauto `
        --hidden-import socketio `
        --hidden-import engineio.async_drivers.threading `
        --hidden-import win32print `
        --hidden-import win32api `
        --distpath $OutputDir `
        --workpath $WorkDir `
        $EntryPoint
    if ($LASTEXITCODE -ne 0) {
        throw "PyInstaller failed with exit code $LASTEXITCODE."
    }
    Write-Host "Method B standalone Windows agent created at $OutputDir\PrintNest-MethodB-Agent.exe"
}
finally {
    Pop-Location
}
