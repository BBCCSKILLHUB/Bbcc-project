# BBCC Skill Hub — Local Release Keystore Generator (Windows PowerShell)
# Run: powershell -ExecutionPolicy Bypass -File .\scripts\make-keystore.ps1
# IMPORTANT: Keep bbcc-release.jks and your passwords backed up safely! Never commit .jks to GitHub.

$ErrorActionPreference = "Stop"

$keytool = (Get-Command keytool -ErrorAction SilentlyContinue).Source
if (-not $keytool) {
  $candidates = @(
    "$env:JAVA_HOME\bin\keytool.exe",
    "C:\Program Files\Android\Android Studio\jbr\bin\keytool.exe",
    "C:\Program Files\Eclipse Adoptium\jdk-21*\bin\keytool.exe",
    "C:\Program Files\Microsoft\jdk-*\bin\keytool.exe"
  )
  foreach ($c in $candidates) {
    $resolved = Resolve-Path $c -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($resolved) { $keytool = $resolved.Path; break }
  }
}

if (-not $keytool) {
  Write-Host "ERROR: keytool.exe not found. Please install JDK 17/21 or Android Studio first." -ForegroundColor Red
  exit 1
}

$ksPath = Join-Path (Get-Location) "bbcc-release.jks"
if (Test-Path $ksPath) {
  Write-Host "Found existing keystore: $ksPath" -ForegroundColor Yellow
} else {
  $alias = Read-Host "Enter Key Alias (press Enter for 'bbcc-key')"
  if ([string]::IsNullOrWhiteSpace($alias)) { $alias = "bbcc-key" }

  $storePass = Read-Host "Enter Store Password (min 6 chars)"
  $keyPass = Read-Host "Enter Key Password (press Enter to use same as Store Password)"
  if ([string]::IsNullOrWhiteSpace($keyPass)) { $keyPass = $storePass }

  & $keytool -genkeypair -v `
    -keystore $ksPath `
    -alias $alias `
    -keyalg RSA `
    -keysize 2048 `
    -validity 10000 `
    -storepass $storePass `
    -keypass $keyPass `
    -dname "CN=BBCC Skill Hub, OU=Education, O=Bal Bharti Coaching Centre, L=Madhubani, ST=Bihar, C=IN"

  if ($LASTEXITCODE -ne 0) { exit 1 }
  Write-Host "`nKeystore created: $ksPath" -ForegroundColor Green
}

$bytes = [IO.File]::ReadAllBytes($ksPath)
$b64 = [Convert]::ToBase64String($bytes)
Set-Clipboard -Value $b64

Write-Host "`nSUCCESS! KEYSTORE_BASE64 has been copied to your Clipboard." -ForegroundColor Green
Write-Host "Now add these 4 Secrets in GitHub -> Settings -> Secrets and variables -> Actions:" -ForegroundColor Cyan
Write-Host "  1. KEYSTORE_BASE64  -> Paste from Clipboard (Ctrl+V)"
Write-Host "  2. STORE_PASSWORD   -> Your Store Password"
Write-Host "  3. KEY_ALIAS        -> Your Key Alias (e.g. bbcc-key)"
Write-Host "  4. KEY_PASSWORD     -> Your Key Password"
