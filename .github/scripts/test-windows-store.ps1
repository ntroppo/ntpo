# This script trusts a throwaway certificate and installs NTPO. It belongs on a disposable hosted runner only.
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if (!$IsWindows -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:GITHUB_ACTIONS -ne 'true') {
    throw 'Run this test only on a GitHub-hosted Windows runner.'
}

$family = 'ntroppo.ntpo_4hztkp74fsmsr'
$publisher = 'CN=5005F25A-D18B-4507-953E-0C090E99D25E'
$major, $rest = $env:STORE_VERSION -split '\.', 2
$expectedVersion = "$([int]$major + 1).$rest.0"
$package = Get-Item -LiteralPath "release/NTPO-$env:STORE_VERSION-x64-store.msix"
"Store package: $($package.Name), $([math]::Round($package.Length / 1MB)) MB"

function Get-Ntpo { Get-AppxPackage -Name 'ntroppo.ntpo' }
function Get-NtpoProcess([string] $Root) {
    @(Get-Process | Where-Object { $_.Path -and $_.Path.StartsWith($Root, [StringComparison]::OrdinalIgnoreCase) })
}
function Wait-Until([string] $What, [scriptblock] $Check, [int] $Seconds = 90) {
    $deadline = (Get-Date).AddSeconds($Seconds)
    while (!(& $Check)) {
        if ((Get-Date) -gt $deadline) { throw "Timed out waiting for $What" }
        Start-Sleep -Milliseconds 500
    }
    "OK: $What"
}
# One run costs a full build, so a failed check does not hide the later ones.
$failures = [System.Collections.Generic.List[string]]::new()
function Test-Step([string] $Name, [scriptblock] $Step) {
    try { & $Step }
    catch {
        $failures.Add("${Name}: $_")
        "FAILED: ${Name}: $_"
    }
}
function Stop-Ntpo([string] $Root) {
    Get-NtpoProcess $Root | Stop-Process -Force -ErrorAction SilentlyContinue
    Wait-Until 'ntpo to close' { @(Get-NtpoProcess $Root).Count -eq 0 } 30
}

# Microsoft signs the submitted package. Here a copy gets a certificate only this runner trusts.
$copy = Join-Path $env:RUNNER_TEMP 'ntpo-store-test.msix'
Copy-Item -LiteralPath $package.FullName -Destination $copy
$certificate = New-SelfSignedCertificate -Type Custom -Subject $publisher -KeyUsage DigitalSignature `
    -FriendlyName 'ntpo store test' -CertStoreLocation 'Cert:\CurrentUser\My' `
    -TextExtension @('2.5.29.37={text}1.3.6.1.5.5.7.3.3', '2.5.29.19={text}')
$cer = Join-Path $env:RUNNER_TEMP 'ntpo-store-test.cer'
Export-Certificate -Cert $certificate -FilePath $cer | Out-Null
Import-Certificate -FilePath $cer -CertStoreLocation 'Cert:\LocalMachine\TrustedPeople' | Out-Null
$signtool = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin\10.*\x64\signtool.exe" |
    Sort-Object { [version]$_.Directory.Parent.Name } -Descending | Select-Object -First 1
& $signtool.FullName sign /fd SHA256 /sha1 $certificate.Thumbprint $copy
if ($LASTEXITCODE) { throw "signtool failed with $LASTEXITCODE" }

Add-AppxPackage -Path $copy
$installed = Get-Ntpo
if (!$installed) { throw 'The package did not install.' }
if ($installed.PackageFamilyName -ne $family) { throw "Unexpected family $($installed.PackageFamilyName)" }
if ($installed.Version -ne $expectedVersion) { throw "Unexpected version $($installed.Version)" }
$root = $installed.InstallLocation
"Installed $($installed.PackageFullName) in $root"
if (Test-Path -LiteralPath "$root\app\resources\app-update.yml") { throw 'A Store build must not carry an update feed.' }

$userData = Join-Path $env:APPDATA 'ntpo'
$ntpoHome = Join-Path $env:USERPROFILE '.ntpo'
if ((Test-Path -LiteralPath $userData) -or (Test-Path -LiteralPath $ntpoHome)) { throw 'The test needs a clean profile.' }

Test-Step 'Start menu' {
    Start-Process "shell:AppsFolder\$family!ntpo"
    Wait-Until 'the Start menu entry to open a window' { Get-NtpoProcess $root | Where-Object MainWindowHandle -ne 0 }
}
Test-Step 'AppData' {
    Wait-Until 'settings in the real AppData folder' { Test-Path -LiteralPath $userData }
    $hidden = Join-Path $env:LOCALAPPDATA "Packages\$family\LocalCache\Roaming\ntpo"
    if (Test-Path -LiteralPath $hidden) { throw "Windows redirected AppData to $hidden" }
}
Test-Step 'ntpo command from a terminal outside the package' {
    $command = Join-Path $ntpoHome 'desktop\bin\ntpo.cmd'
    Wait-Until 'the ntpo command' { Test-Path -LiteralPath $command }
    $reported = & $command --version
    if ($LASTEXITCODE) { throw "ntpo --version failed with $LASTEXITCODE" }
    "ntpo --version: $reported"
    if ("$reported" -notmatch [regex]::Escape($env:STORE_VERSION)) { throw 'The ntpo command reports another version.' }
}
Test-Step 'local server' {
    Wait-Until 'the local server' {
        foreach ($process in Get-NtpoProcess $root) {
            foreach ($socket in Get-NetTCPConnection -State Listen -OwningProcess $process.Id -ErrorAction SilentlyContinue) {
                try {
                    if ((Invoke-WebRequest "http://127.0.0.1:$($socket.LocalPort)/" -TimeoutSec 5).StatusCode -eq 200) { return $true }
                } catch { }
            }
        }
        $false
    }
}
Test-Step 'close' { Stop-Ntpo $root }
Test-Step 'ntpo:// link' {
    Start-Process 'ntpo://new?prompt=hello'
    Wait-Until 'an ntpo:// link to open a window' { Get-NtpoProcess $root | Where-Object MainWindowHandle -ne 0 }
}
Test-Step 'close after the link' { Stop-Ntpo $root }
Test-Step 'removal' {
    Remove-AppxPackage -Package $installed.PackageFullName
    if (Get-Ntpo) { throw 'The package is still installed.' }
    Wait-Until 'the app folder to go away' { !(Test-Path -LiteralPath "$root\app\NTPO.exe") }
    foreach ($kept in $userData, $ntpoHome) {
        if (!(Test-Path -LiteralPath $kept)) { throw "Removing the app deleted $kept" }
    }
    'OK: removing the app kept conversations and settings'
}

if ($failures.Count) {
    Get-ChildItem -LiteralPath $ntpoHome -Recurse -Depth 3 -ErrorAction SilentlyContinue | Select-Object -First 60 -ExpandProperty FullName
    throw "$($failures.Count) checks failed:`n$($failures -join "`n")"
}
