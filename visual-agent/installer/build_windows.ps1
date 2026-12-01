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

$EntryPoint = Join-Path $AgentDir "visual_agent\__main__.py"
$OutputDir = Join-Path $AgentDir "dist"
$WorkDir = Join-Path $AgentDir "build"

Push-Location $RepoRoot
try {
    & $Python -m PyInstaller --noconfirm --clean --onedir `
        --name PrintNestVisualAgent `
        --paths $AgentDir `
        --distpath $OutputDir `
        --workpath $WorkDir `
        $EntryPoint
    if ($LASTEXITCODE -ne 0) {
        throw "PyInstaller failed with exit code $LASTEXITCODE."
    }
    Write-Host "Foundation bundle created in $OutputDir\PrintNestVisualAgent."
    Write-Host "This bundle validates configuration only; it does not print."
}
finally {
    Pop-Location
}
