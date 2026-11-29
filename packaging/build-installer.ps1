<#
  Builds the StellarVisor installer from a compiled stellarvisor.exe, in one go:

      powershell -ExecutionPolicy Bypass -File packaging\build-installer.ps1 -Exe src-tauri\target\release\stellarvisor.exe -Version 1.14.0 `
          -ThumbsDll packaging\thumbs\target\x86_64-pc-windows-msvc\release\stellarvisor_thumbs.dll

  Result: dist\StellarVisor_<version>_x64-setup.exe (with its .sha256)
  1. draws the icon, the wizard artwork and the file-type icons (tools/make_installer_assets.py, into
     build\installer-assets: Python 3 with Pillow, pip install pillow)
  2. compiles packaging\StellarVisor.iss with Inno Setup 6.7 or later (winget install JRSoftware.InnoSetup, or
     choco upgrade innosetup). STELLARVISOR_ISCC can point at a particular ISCC.exe.
  -ThumbsDll is the PDF thumbnail handler for File Explorer (shipped next to the program, registered with the PDF
   kind), built from packaging\thumbs:
      cargo build --release --manifest-path packaging\thumbs\Cargo.toml --target x86_64-pc-windows-msvc
  -Python picks the Python to use (default: python, then py -3).
#>
param(
    [Parameter(Mandatory = $true)][string]$Exe,
    [Parameter(Mandatory = $true)][string]$Version,
    [Parameter(Mandatory = $true)][string]$ThumbsDll,
    [string]$Python
)
$ErrorActionPreference = "Stop"
if ($Version -notmatch '^\d+\.\d+\.\d+$') { throw "-Version must look like 1.14.0 (got '$Version')" }
# the program, as a full path (ISCC resolves relative paths from packaging\, not from here)
$exePath = (Resolve-Path -LiteralPath $Exe).Path
$thumbsPath = (Resolve-Path -LiteralPath $ThumbsDll).Path
$root = Split-Path $PSScriptRoot -Parent
Push-Location $root
try {
    Write-Host "StellarVisor $Version installer, from $exePath" -ForegroundColor Cyan

    # 1. the artwork
    $py = $null
    $pyArgs = @()
    if ($Python) { $py = $Python }
    elseif (Get-Command python -CommandType Application -ErrorAction SilentlyContinue) { $py = "python" }
    elseif (Get-Command py -CommandType Application -ErrorAction SilentlyContinue) { $py = "py"; $pyArgs = @("-3") }
    else { throw "Python 3 was not found (python, py -3): install it, then pip install pillow" }
    # (a probe that fails writes to stderr, which "Stop" would turn into an error of its own in Windows PowerShell)
    & { $ErrorActionPreference = "Continue"; & $py @pyArgs -c "import PIL" 2>$null }
    if ($LASTEXITCODE -ne 0) { throw "Pillow is missing for $py`: run $py -m pip install pillow" }
    & $py @pyArgs tools\make_installer_assets.py
    if ($LASTEXITCODE -ne 0) { throw "tools\make_installer_assets.py failed (exit code $LASTEXITCODE)" }

    # 2. the installer
    $iscc = @($env:STELLARVISOR_ISCC, "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe",
              "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe", "$env:ProgramFiles\Inno Setup 6\ISCC.exe") |
            Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
    if (-not $iscc) {
        $cmd = Get-Command ISCC.exe -ErrorAction SilentlyContinue
        if ($cmd) { $iscc = $cmd.Source }
    }
    if (-not $iscc) { throw "Inno Setup not found: winget install JRSoftware.InnoSetup (or choco upgrade innosetup)" }
    Write-Host "  compiling with $iscc..."
    & $iscc /Q "/DAppVersion=$Version" "/DAppExeSrc=$exePath" "/DThumbsDllSrc=$thumbsPath" "packaging\StellarVisor.iss"
    if ($LASTEXITCODE -ne 0) { throw "Inno Setup failed (exit code $LASTEXITCODE)" }

    $out = Get-Item "dist\StellarVisor_${Version}_x64-setup.exe"
    $hash = (Get-FileHash $out -Algorithm SHA256).Hash
    Set-Content "$($out.FullName).sha256" "$hash  $($out.Name)" -Encoding ascii
    Write-Host ("Done: {0} ({1:N1} MB)`nSHA-256 {2}" -f $out.FullName, ($out.Length / 1MB), $hash) -ForegroundColor Green
} finally {
    Pop-Location
}
