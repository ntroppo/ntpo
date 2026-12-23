# Destructive installer testing is restricted to fresh GitHub-hosted Windows runners.
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if (!$IsWindows -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:GITHUB_REPOSITORY -ne 'ntroppo/ntpo') {
    throw 'This upgrade check requires the private repository and a hosted Windows runner.'
}
$repo = 'ntroppo/ntpo'
$api = "repos/$repo/actions"
$ref = 'integration/windows-qa'
$runs = gh api "$api/workflows/460914093/runs?branch=integration%2Fwindows-qa&event=push&status=success&per_page=2" | ConvertFrom-Json
if ($LASTEXITCODE -or $runs.workflow_runs.Count -ne 2) { throw 'Need two successful QA builds.' }
$previous = $runs.workflow_runs[1]
$next = $runs.workflow_runs[0]
foreach ($run in @($previous, $next)) {
    if ($run.head_branch -ne $ref -or $run.head_repository.id -ne 1433891958 -or $run.path -ne '.github/workflows/windows.yml' -or $run.conclusion -ne 'success') { throw 'Unexpected QA source.' }
}
if ($next.head_sha -ne $env:GITHUB_SHA) { throw 'Wait for the selected QA commit to pass Windows packaging.' }
$base = Join-Path $env:RUNNER_TEMP 'QA 이전 버전'
$target = Join-Path $env:RUNNER_TEMP 'qa-target'
$dir = Join-Path $env:RUNNER_TEMP 'ntpo 설치 테스트'
if (Test-Path $dir) { throw 'Expected clean test install.' }
$artifacts = gh api "$api/runs/$($previous.id)/artifacts" | ConvertFrom-Json
$artifact = @($artifacts.artifacts | Where-Object { !$_.expired -and $_.name.StartsWith('ntpo-update-') })
if ($artifact.Count -ne 1 -or $artifact[0].name -notmatch '^ntpo-update-(\d+\.\d+\.\d+-preview\.\d{8}\.\d+)-([0-9a-f]{128})$') { throw 'Missing previous installer.' }
$oldVersion = $Matches[1]
$hash = $Matches[2]
gh run download $previous.id -R $repo -n $artifact[0].name -D $base
if ($LASTEXITCODE) { throw 'Previous download failed.' }
$setup = Join-Path $base "NTPO-$oldVersion-x64.exe"
if ((Get-FileHash -LiteralPath $setup -Algorithm SHA512).Hash -ne $hash) { throw 'Installer integrity mismatch.' }
gh run download $next.id -R $repo -n ntpo-windows-x64 -D $target
if ($LASTEXITCODE) { throw 'Target download failed.' }
$meta = Get-Content -LiteralPath "$target\checksums.json" -Raw | ConvertFrom-Json
if ($meta.source -ne $next.head_sha -or $meta.version -notmatch '^\d+\.\d+\.\d+-preview\.\d{8}\.\d+$') { throw 'Unexpected target.' }
$env:QA_TARGET = $meta.version
Expand-Archive -LiteralPath "$target\NTPO-$env:QA_TARGET-x64.zip" -DestinationPath "$target\expected"
$install = Start-Process -FilePath $setup -ArgumentList '/S',"/D=$dir" -Wait -PassThru
if ($install.ExitCode) { throw 'Initial installation failed.' }
$env:QA_BINARY = Join-Path $dir 'NTPO.exe'
node apps/desktop/scripts/windows-qa-upgrade.mjs
if ($LASTEXITCODE) { throw 'Desktop update failed.' }
$deadline = [DateTime]::UtcNow.AddMinutes(3)
do {
    $windows = @(Get-Process -Name NTPO -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $env:QA_BINARY -and $_.MainWindowHandle -ne 0 })
    if ($windows.Count -eq 1) { break }
    Start-Sleep -Seconds 2
} while ([DateTime]::UtcNow -lt $deadline)
if ($windows.Count -ne 1) { throw 'Installer did not restart the desktop.' }
foreach ($file in 'NTPO.exe', 'resources\app.asar', 'resources\server.asar') {
    if ((Get-FileHash -LiteralPath "$target\expected\$file").Hash -ne (Get-FileHash -LiteralPath "$dir\$file").Hash) {
        throw "Unexpected installed payload for $file"
    }
}
Write-Host "PASS one-click upgrade $oldVersion -> $env:QA_TARGET, payload matches, one relaunched window."
