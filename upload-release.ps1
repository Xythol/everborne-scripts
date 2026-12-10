# upload-release.ps1
# Builds the debug APK and publishes it as a GitHub release.
# Usage:     PowerShell -ExecutionPolicy Bypass -File ".\upload-release.ps1"
# With desc: PowerShell -ExecutionPolicy Bypass -File ".\upload-release.ps1" -Description "- Fix A`n- Fix B"
#
# Requires: GitHub CLI (gh), authenticated via `gh auth login`.
# gh manages the token itself — nothing is read or stored by this script.

param(
    [string]$Description = ""
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

# ── Config ────────────────────────────────────────────────────────────────────
$OWNER = "Xythol"
$REPO  = "everborne-scripts"
$SLUG  = "$OWNER/$REPO"

$SCRIPT_DIR   = $PSScriptRoot
$ANDROID_DIR  = Join-Path $SCRIPT_DIR "everborne-android"
$VERSION_JSON = Join-Path $SCRIPT_DIR "version.json"

# ── Check gh ──────────────────────────────────────────────────────────────────
if (-not (Get-Command gh -ErrorAction SilentlyContinue)) { throw "GitHub CLI (gh) not found. Install it and run: gh auth login" }
gh auth status | Out-Null
if ($LASTEXITCODE -ne 0) { throw "gh is not authenticated. Run: gh auth login" }

# ── Read version ──────────────────────────────────────────────────────────────
$ver         = Get-Content $VERSION_JSON | ConvertFrom-Json
$versionName = $ver.versionName
$tagName     = "v$versionName"
$apkName     = "everborne-$versionName-debug.apk"
$apkPath     = Join-Path $ANDROID_DIR "app\build\outputs\apk\debug\$apkName"

# ── Build ─────────────────────────────────────────────────────────────────────
Write-Host "`n==> Building APK ($versionName)..." -ForegroundColor Cyan
Push-Location $ANDROID_DIR
try {
    .\gradlew.bat assembleDebug
    if ($LASTEXITCODE -ne 0) { throw "Gradle build failed." }
} finally {
    Pop-Location
}
if (-not (Test-Path $apkPath)) { throw "APK not found at: $apkPath" }
Write-Host "    APK built: $apkPath" -ForegroundColor Green

# ── Replace existing release with the same tag ───────────────────────────────
Write-Host "`n==> Checking for existing release $tagName..." -ForegroundColor Cyan
# gh writes "release not found" to stderr; under -Stop that would be fatal in PS 5.1.
$prevEap = $ErrorActionPreference
$ErrorActionPreference = "Continue"
gh release view $tagName --repo $SLUG *> $null
$releaseExists = ($LASTEXITCODE -eq 0)
$ErrorActionPreference = $prevEap
if ($releaseExists) {
    Write-Host "    Release already exists. Deleting..." -ForegroundColor Yellow
    gh release delete $tagName --repo $SLUG --yes --cleanup-tag
    if ($LASTEXITCODE -ne 0) { throw "Failed to delete existing release." }
} else {
    Write-Host "    No existing release found." -ForegroundColor Gray
}

# ── Create release and upload APK ────────────────────────────────────────────
Write-Host "`n==> Creating release $tagName and uploading $apkName..." -ForegroundColor Cyan
if (-not $Description) { $Description = "- Bug fix release" }

gh release create $tagName $apkPath `
    --repo $SLUG `
    --target master `
    --title "Android $tagName" `
    --notes $Description
if ($LASTEXITCODE -ne 0) { throw "gh release create failed." }

Write-Host "`n==> Done! Release: https://github.com/$SLUG/releases/tag/$tagName`n" -ForegroundColor Cyan
