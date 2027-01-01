# Installs Hyper Mode for Claude Code and the Claude desktop app on Windows, for this user only.
# It copies the mod to .claude\mods\hyper-mode and names that folder in .claude\settings.json.
# What was there before is kept in .claude\backups.
param([switch]$Uninstall)
$ErrorActionPreference = 'Stop'

$claude = if ($env:CLAUDE_CONFIG_DIR) { $env:CLAUDE_CONFIG_DIR } else { Join-Path $env:USERPROFILE '.claude' }
$mods = Join-Path $claude 'mods'
$mod = Join-Path $mods 'hyper-mode'
$settings = Join-Path $claude 'settings.json'
$backups = Join-Path $claude 'backups'
$stamp = Get-Date -Format 'yyyy-MM-dd_HHmmss'
$source = Join-Path $PSScriptRoot 'hyper-mode'

if (-not $Uninstall -and -not (Test-Path (Join-Path $source '.claude-plugin\plugin.json'))) {
    throw 'The hyper-mode folder is not beside this installer. Extract the whole zip first, then run it again.'
}
New-Item -ItemType Directory -Force $mods, $backups | Out-Null

# Read the settings before anything is changed: a file that is not valid JSON stops the installer here.
$json = [pscustomobject]@{}
if (Test-Path $settings) {
    $text = [IO.File]::ReadAllText($settings)
    if ($text.Trim()) { $json = $text | ConvertFrom-Json }
    Copy-Item $settings (Join-Path $backups "settings.json-before-hyper-mode_$stamp")
}

if (Test-Path $mod) {
    Move-Item $mod (Join-Path $backups "hyper-mode_$stamp")
    Write-Host "The version you had is kept in $backups\hyper-mode_$stamp"
}
if (-not $Uninstall) {
    Copy-Item $source $mod -Recurse
    Copy-Item (Join-Path $PSScriptRoot 'pack-hyper-mode.py') $mods -Force
}

# Other mods named there stay.
$name = 'CLAUDE_CODE_PLUGIN_DIRS'
if (-not $json.PSObject.Properties['env']) { $json | Add-Member env ([pscustomobject]@{}) }
$old = if ($json.env.PSObject.Properties[$name]) { $json.env.$name } else { '' }
$dirs = @($old -split ';' | Where-Object { $_ -and $_.TrimEnd('\', '/') -ne $mod })
if (-not $Uninstall) { $dirs += $mod }
if ($dirs.Count) { $json.env | Add-Member $name ($dirs -join ';') -Force } else { $json.env.PSObject.Properties.Remove($name) }
[IO.File]::WriteAllText($settings, ($json | ConvertTo-Json -Depth 100), (New-Object Text.UTF8Encoding $false))

if ($Uninstall) { Write-Host 'Hyper Mode is removed.' } else { Write-Host 'Hyper Mode is installed.' }
Write-Host 'Now quit Claude from the system tray (right-click its icon, Quit), then open it again.'
