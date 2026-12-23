# This script installs and removes NTPO. It belongs on a disposable hosted runner only.
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if (!$IsWindows -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:GITHUB_ACTIONS -ne 'true') {
    throw 'Run this test only on a GitHub-hosted Windows runner.'
}
if ($env:PREVIEW_VERSION -notmatch '^\d+\.\d+\.\d+-preview\.\d{8}\.\d+$') {
    throw 'Expected an NTPO Windows preview version.'
}

function Invoke-DesktopCheck([string] $Script) {
    Write-Host "Testing $Script using $env:REVIEW_BINARY"
    node $Script
    if ($LASTEXITCODE) { throw "$Script exited with code $LASTEXITCODE" }
}

function Get-Sha256([string] $File) {
    (Get-FileHash -LiteralPath $File -Algorithm SHA256).Hash.ToLowerInvariant()
}

$stem = "NTPO-$env:PREVIEW_VERSION-x64"
$installer = Get-Item -LiteralPath "release/$stem.exe"
$zip = Get-Item -LiteralPath "release/$stem.zip"
$root = Join-Path $env:RUNNER_TEMP "ntpo 한글 경로"
$installed = Join-Path $env:RUNNER_TEMP "ntpo 설치 테스트"
if ((Test-Path -LiteralPath $root) -or (Test-Path -LiteralPath $installed)) {
    throw 'The preview test needs clean directories.'
}

Expand-Archive -LiteralPath $zip.FullName -DestinationPath $root
$binary = Get-Item -LiteralPath "$root\NTPO.exe"
$env:REVIEW_BINARY = $binary.FullName
$env:REVIEW_CAPTURES = Join-Path $env:GITHUB_WORKSPACE 'review-captures\zip'
Invoke-DesktopCheck 'apps/desktop/scripts/workbench-smoke.mjs'
Invoke-DesktopCheck 'apps/desktop/scripts/workbench-switch.mjs'
Invoke-DesktopCheck 'scripts/workbench-perf.mjs'

# NSIS requires /D= to be the last argument, with no quotes even for spaces.
$setup = Start-Process -FilePath $installer.FullName -ArgumentList '/S',"/D=$installed" -Wait -PassThru
if ($setup.ExitCode -ne 0) { throw "Installation failed with code $($setup.ExitCode)" }
$uninstaller = @(Get-ChildItem -LiteralPath $installed -Filter 'Uninstall*.exe' -File)
if ($uninstaller.Count -ne 1) { throw 'Expected one installed uninstaller.' }
try {
    if ($uninstaller[0].Name -ne 'Uninstall NTPO.exe') { throw 'Unexpected QA install marker.' }
    if ((Get-Content -LiteralPath "$installed\resources\app-update.yml" -First 1) -ne 'provider: ntpo-windows-qa') {
        throw 'Missing the private Windows QA update feed.'
    }
    foreach ($file in 'NTPO.exe', 'resources\app.asar', 'resources\server.asar') {
        if ((Get-Sha256 "$installed\$file") -ne (Get-Sha256 "$root\$file")) {
            throw "The installer and ZIP disagree on $file"
        }
    }
    $env:REVIEW_BINARY = Join-Path $installed 'NTPO.exe'
    $env:REVIEW_CAPTURES = Join-Path $env:GITHUB_WORKSPACE 'review-captures\installed'
    Invoke-DesktopCheck 'apps/desktop/scripts/workbench-smoke.mjs'
    Invoke-DesktopCheck 'apps/desktop/scripts/workbench-switch.mjs'
} finally {
    $remove = Start-Process -FilePath $uninstaller[0].FullName -ArgumentList '/S' -Wait -PassThru
    if ($remove.ExitCode -ne 0 -or (Test-Path -LiteralPath "$installed\NTPO.exe")) {
        throw "Silent uninstall failed with code $($remove.ExitCode)"
    }
}

$files = foreach ($file in $installer, $zip, $binary) {
    $signature = if ($file.Extension -eq '.exe') {
        (Get-AuthenticodeSignature -LiteralPath $file.FullName).Status.ToString()
    }
    [pscustomobject]@{
        file = $file.Name
        sha256 = Get-Sha256 $file.FullName
        bytes = $file.Length
        signature = $signature
    }
}
$manifest = [ordered]@{
    version = $env:PREVIEW_VERSION
    productVersion = $binary.VersionInfo.ProductVersion
    architecture = 'x64'
    source = $env:GITHUB_SHA
    run = "$env:GITHUB_SERVER_URL/$env:GITHUB_REPOSITORY/actions/runs/$env:GITHUB_RUN_ID"
    windows = [Environment]::OSVersion.VersionString
    files = $files
}
$manifest | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath 'release/checksums.json' -Encoding utf8NoBOM
$files[0..1] | ForEach-Object { "$($_.sha256)  $($_.file)" } |
    Set-Content -LiteralPath 'release/SHA256SUMS' -Encoding ascii
Get-Content -LiteralPath 'release/checksums.json'
