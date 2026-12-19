$ErrorActionPreference = "Stop"
$Install = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Install
$Node = Get-Command node -ErrorAction SilentlyContinue
if (-not $Node) {
  Write-Error "Node.js is required. Install it, then run this again from the same folder."
}
Write-Host "Install folder: $Install"
Write-Host "Searching for MetaQuotes from this folder and the machine data directories."
& node (Join-Path $Install "hive-link.mjs")
