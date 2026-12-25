# Optional: LightDesk bei der Windows-Anmeldung starten. Entfernen: autostart.ps1 -Remove
param([switch]$Remove)
$link = Join-Path ([Environment]::GetFolderPath('Startup')) 'LightDesk.lnk'
if ($Remove) { if (Test-Path $link) { Remove-Item $link }; Write-Host 'Entfernt.'; exit }
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$s = (New-Object -ComObject WScript.Shell).CreateShortcut($link)
$s.TargetPath = Join-Path $root 'start.bat'
$s.WorkingDirectory = $root
$s.WindowStyle = 7
$s.Save()
Write-Host "LightDesk startet ab jetzt bei der Anmeldung ($link)."
