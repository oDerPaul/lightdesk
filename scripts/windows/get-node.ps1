# Laedt node.exe nach runtime\win-x64 und prueft die Pruefsumme. Keine Installation, keine Registry.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$base = 'https://nodejs.org/dist/latest-v24.x'
$target = Join-Path $PSScriptRoot '..\..\runtime\win-x64'
New-Item -ItemType Directory -Force $target | Out-Null
$tmp = Join-Path $target 'node.download'
try {
  $sums = (Invoke-WebRequest "$base/SHASUMS256.txt" -UseBasicParsing).Content
  if ($sums -is [byte[]]) { $sums = [Text.Encoding]::UTF8.GetString($sums) }
  $line = $sums -split "`n" | Where-Object { $_ -match '\swin-x64/node\.exe\s*$' }
  $expected = ($line -split '\s+')[0]
  Write-Host 'Lade node.exe ...'
  Invoke-WebRequest "$base/win-x64/node.exe" -OutFile $tmp -UseBasicParsing
  if (-not $expected -or (Get-FileHash $tmp -Algorithm SHA256).Hash -ne $expected) { throw 'Pruefsumme stimmt nicht.' }
  Move-Item -Force $tmp (Join-Path $target 'node.exe')
  Write-Host 'Fertig.'
} catch {
  if (Test-Path $tmp) { Remove-Item -Force $tmp }
  Write-Host "Fehler: $_"
  exit 1
}
