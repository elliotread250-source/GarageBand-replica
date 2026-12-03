# Installs the freshly built installer silently, checks where it landed, starts the app,
# then uninstalls it silently. Run on a Windows CI runner after `pnpm package:win`.
$ErrorActionPreference = 'Stop'
$setup = Get-ChildItem apps/desktop/release -Filter '*Setup*.exe' | Select-Object -First 1
if (-not $setup) { throw 'No installer found in apps/desktop/release' }
$dir = Join-Path $env:LOCALAPPDATA 'Programs\GarageBand Replica'
$exe = Join-Path $dir 'GarageBand Replica.exe'

Write-Host "Installing $($setup.Name) silently"
Start-Process $setup.FullName -ArgumentList '/S' -Wait
if (-not (Test-Path $exe)) {
  Get-ChildItem (Join-Path $env:LOCALAPPDATA 'Programs') -ErrorAction SilentlyContinue | Format-Table Name
  throw "The app was not installed at $exe"
}
foreach ($file in 'resources\content\soundfonts\FluidR3_GM.sf2', 'resources\licenses\LGPL-3.0.txt', 'resources\THIRD_PARTY_NOTICES.md') {
  if (-not (Test-Path (Join-Path $dir $file))) { throw "Missing from the install: $file" }
}
$shortcut = Join-Path ([Environment]::GetFolderPath('Programs')) 'GarageBand Replica.lnk'
if (-not (Test-Path $shortcut)) { throw "No Start menu shortcut at $shortcut" }

Write-Host 'Starting the app'
$env:GBR_USER_DATA = Join-Path $env:RUNNER_TEMP 'gbr-smoke-userdata'
$app = Start-Process $exe -PassThru
Start-Sleep -Seconds 15
if ($app.HasExited) { throw "The app exited during start-up with code $($app.ExitCode)" }
Write-Host 'The app is running; stopping it'
Get-Process -Name 'GarageBand Replica' -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep -Seconds 2

$uninstaller = Get-ChildItem $dir -Filter 'Uninstall*.exe' | Select-Object -First 1
if (-not $uninstaller) { throw 'No uninstaller in the install folder' }
Write-Host 'Uninstalling silently'
Start-Process $uninstaller.FullName -ArgumentList '/S' -Wait
for ($i = 0; $i -lt 60 -and (Test-Path $exe); $i++) { Start-Sleep -Seconds 1 }
if (Test-Path $exe) { throw 'The uninstaller left the app behind' }
Write-Host 'Install, start and uninstall all worked'
