@echo off
setlocal
title Spider Trade
echo Spider Trade installs only from GitHub release 1.
echo It does not use the main branch, and it does not use a newer release.
echo.
set "SRC=%~f0"
set "PS1=%TEMP%\spider-trade-setup.ps1"
powershell -NoProfile -ExecutionPolicy Bypass -EncodedCommand JABiACAAPQAgAEcAZQB0AC0AQwBvAG4AdABlAG4AdAAgAC0ATABpAHQAZQByAGEAbABQAGEAdABoACAAJABlAG4AdgA6AFMAUgBDACAALQBSAGEAdwAKACQAbQBhAHIAawBlAHIAIAA9ACAAIgAjACMAIwAgAFAATwBXAEUAUgBTAEgARQBMAEwAIgAKACQAaQAgAD0AIAAkAGIALgBJAG4AZABlAHgATwBmACgAJABtAGEAcgBrAGUAcgApAAoAaQBmACAAKAAkAGkAIAAtAGwAdAAgADAAKQAgAHsAIABXAHIAaQB0AGUALQBFAHIAcgBvAHIAIAAiAFQAaABpAHMAIABzAGUAdAB1AHAALgBiAGEAdAAgAGkAcwAgAGQAYQBtAGEAZwBlAGQALgAiADsAIABlAHgAaQB0ACAAMQAgAH0ACgAkAGMAbwBkAGUAIAA9ACAAJABiAC4AUwB1AGIAcwB0AHIAaQBuAGcAKAAkAGkAIAArACAAJABtAGEAcgBrAGUAcgAuAEwAZQBuAGcAdABoACkALgBUAHIAaQBtAFMAdABhAHIAdAAoAFsAYwBoAGEAcgBdADEAMwAsACAAWwBjAGgAYQByAF0AMQAwACkACgBTAGUAdAAtAEMAbwBuAHQAZQBuAHQAIAAtAEwAaQB0AGUAcgBhAGwAUABhAHQAaAAgACQAZQBuAHYAOgBQAFMAMQAgAC0AVgBhAGwAdQBlACAAJABjAG8AZABlACAALQBFAG4AYwBvAGQAaQBuAGcAIABVAFQARgA4AAoA
if errorlevel 1 goto :fail
powershell -NoProfile -ExecutionPolicy Bypass -File "%PS1%"
set "RC=%ERRORLEVEL%"
echo.
pause
exit /b %RC%
:fail
echo.
echo Could not read this setup file.
pause
exit /b 1
### POWERSHELL
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

$Owner = "autolistsweb"
$Repo = "grok-gold"
$Tag = "1"
$Root = Join-Path $env:LOCALAPPDATA "SpiderTrade"
$Stage = Join-Path $Root "release-1"
$Api = "https://api.github.com/repos/$Owner/$Repo/releases/tags/$Tag"
$Headers = @{ "User-Agent" = "spider-trade-setup"; "Accept" = "application/vnd.github+json" }

function Say([string]$Message) {
  Write-Host $Message
}

function Keep-Url([string]$Url) {
  if ($Url -match "^https://github\.com/autolistsweb/grok-gold/?$") { return $false }
  if ($Url -match "^https://github\.com/autolistsweb/grok-gold/releases/tag/1/?$") { return $false }
  if ($Url -match "^https://api\.github\.com/") { return $false }
  return $true
}

function File-Name([string]$Url) {
  if ($Url -match "/zipball/") { return "release-1-source.zip" }
  if ($Url -match "/tarball/") { return "release-1-source.tar.gz" }
  $leaf = [System.IO.Path]::GetFileName(([Uri]$Url).AbsolutePath)
  if ([string]::IsNullOrWhiteSpace($leaf)) { return "download.bin" }
  return $leaf
}

Say "Release tag: $Tag"
Say "Install folder: $Root"
Say ""

try {
  $rel = Invoke-RestMethod -Headers $Headers -Uri $Api
} catch {
  Say "Release tag 1 was not found on $Owner/$Repo."
  Say "Upload the project, then on GitHub open Releases and publish a release whose tag is exactly 1."
  Say "Put extra files on that release, or paste their links in the release notes."
  Say "This setup will not download main, and it will not download any other tag."
  exit 1
}

if ([string]$rel.tag_name -ne "1") {
  Say "Refusing tag '$($rel.tag_name)'. Only release 1 is allowed."
  exit 1
}

$urls = New-Object System.Collections.Generic.List[string]
if ($rel.assets) {
  foreach ($asset in $rel.assets) {
    if ($asset.browser_download_url) { [void]$urls.Add([string]$asset.browser_download_url) }
  }
}
if ($rel.body) {
  $found = [regex]::Matches([string]$rel.body, 'https?://[^\s<>"]+')
  foreach ($match in $found) {
    $clean = $match.Value.TrimEnd(".", ",", ";", ")")
    if (Keep-Url $clean) { [void]$urls.Add($clean) }
  }
}
if ($rel.zipball_url) { [void]$urls.Add([string]$rel.zipball_url) }

$seen = @{}
$unique = @()
foreach ($url in $urls) {
  if (-not $url) { continue }
  if ($seen.ContainsKey($url)) { continue }
  if (-not (Keep-Url $url)) { continue }
  $seen[$url] = $true
  $unique += $url
}

if ($unique.Count -eq 0) {
  Say "Release 1 has no files and no links."
  exit 1
}

if (Test-Path $Stage) { Remove-Item -LiteralPath $Stage -Recurse -Force }
New-Item -ItemType Directory -Force -Path $Stage | Out-Null

$n = 0
foreach ($url in $unique) {
  $n += 1
  $name = File-Name $url
  $dest = Join-Path $Stage $name
  if (Test-Path -LiteralPath $dest) { $dest = Join-Path $Stage ("{0}-{1}" -f $n, $name) }
  Say ("Downloading {0}" -f $name)
  Invoke-WebRequest -Headers $Headers -Uri $url -OutFile $dest -UseBasicParsing
}

Get-ChildItem -LiteralPath $Stage -File | ForEach-Object {
  $out = Join-Path $Stage $_.BaseName
  if ($_.Extension -eq ".zip") {
    New-Item -ItemType Directory -Force -Path $out | Out-Null
    Expand-Archive -LiteralPath $_.FullName -DestinationPath $out -Force
  } elseif ($_.Name -like "*.tar.gz" -or $_.Extension -eq ".tgz") {
    New-Item -ItemType Directory -Force -Path $out | Out-Null
    & tar -xf $_.FullName -C $out
  }
}

$candidates = @(Get-ChildItem -LiteralPath $Stage -Recurse -Filter package.json -File | Where-Object { $_.FullName -notmatch "\\node_modules\\" })
$best = $null
foreach ($candidate in $candidates) {
  $bridge = Join-Path $candidate.DirectoryName "public\bridge\hive-link.mjs"
  if (Test-Path -LiteralPath $bridge) { $best = $candidate; break }
}
if (-not $best -and $candidates.Count -gt 0) { $best = $candidates[0] }
if (-not $best) {
  Say "Release 1 downloaded, but it does not contain the Spider Trade app."
  Say "Saved at $Stage"
  exit 1
}

$App = $best.DirectoryName
Say "App folder: $App"

$script:NodeHome = ""
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if ($nodeCmd) {
  Say "Using Node.js at $($nodeCmd.Source)"
} else {
  Say "Node.js is not installed. Downloading the Windows LTS build into the Spider Trade folder."
  $index = Invoke-RestMethod -Headers @{ "User-Agent" = "spider-trade-setup" } -Uri "https://nodejs.org/dist/index.json"
  $lts = $index | Where-Object { $_.lts -and $_.version -like "v22.*" } | Select-Object -First 1
  if (-not $lts) { $lts = $index | Where-Object { $_.lts } | Select-Object -First 1 }
  $ver = [string]$lts.version
  $zipName = "node-$ver-win-x64.zip"
  $zipPath = Join-Path $Root $zipName
  $nodeUrl = "https://nodejs.org/dist/$ver/$zipName"
  Say "Downloading $nodeUrl"
  Invoke-WebRequest -Headers @{ "User-Agent" = "spider-trade-setup" } -Uri $nodeUrl -OutFile $zipPath -UseBasicParsing
  Expand-Archive -LiteralPath $zipPath -DestinationPath $Root -Force
  $extracted = Join-Path $Root "node-$ver-win-x64"
  $script:NodeHome = Join-Path $Root "node"
  if (Test-Path -LiteralPath $script:NodeHome) { Remove-Item -LiteralPath $script:NodeHome -Recurse -Force }
  Rename-Item -LiteralPath $extracted -NewName "node"
  $env:Path = $script:NodeHome + ";" + $env:Path
  Say "Node.js $ver is ready."
}

Say "Installing packages from the lockfile. This can take a few minutes."
Push-Location -LiteralPath $App
& npm ci --no-audit --no-fund
if ($LASTEXITCODE -ne 0) {
  Say "Lockfile install failed. Installing from package.json instead."
  & npm install --no-audit --no-fund
}
if ($LASTEXITCODE -ne 0) {
  Say "npm install failed. The app was left at $App"
  Pop-Location
  exit 1
}
Pop-Location

$copied = 0
$ea = Get-ChildItem -LiteralPath $App -Recurse -Filter SwarmController.mq4 -File | Select-Object -First 1
$termRoot = Join-Path $env:APPDATA "MetaQuotes\Terminal"
if ($ea -and (Test-Path -LiteralPath $termRoot)) {
  Get-ChildItem -LiteralPath $termRoot -Directory | ForEach-Object {
    $experts = Join-Path $_.FullName "MQL4\Experts"
    if (Test-Path -LiteralPath $experts) {
      Copy-Item -LiteralPath $ea.FullName -Destination (Join-Path $experts "SwarmController.mq4") -Force
      $copied += 1
      Say "Copied the EA into $experts"
    }
  }
}
if ($copied -eq 0) {
  Say "MetaTrader 4 data was not found. After MT4 is installed, run this setup again."
}

$nodeLine = ""
if ($script:NodeHome) { $nodeLine = 'set "PATH=' + $script:NodeHome + ';%PATH%"' }
$start = Join-Path $Root "start-spider-trade.bat"
$startBody = @'
@echo off
__NODE__
set "VITE_AUTH_ENABLED=false"
start "Hive linker" /D "__APP__" cmd /k node public\bridge\hive-link.mjs
start "Spider Trade desk" /D "__APP__" cmd /k "set VITE_AUTH_ENABLED=false&& npm run dev"
echo Waiting for the desk...
set /a n=0
:wait
set /a n+=1
if %n% GTR 90 goto open
powershell -NoProfile -Command "try { (Invoke-WebRequest -UseBasicParsing http://127.0.0.1:8080/ -TimeoutSec 2) | Out-Null; exit 0 } catch { exit 1 }"
if errorlevel 1 (
  timeout /t 2 >nul
  goto wait
)
:open
start "" http://127.0.0.1:8080/
'@
$startBody = $startBody.Replace("__APP__", $App).Replace("__NODE__", $nodeLine)
Set-Content -LiteralPath $start -Value $startBody -Encoding ASCII

$desktop = [Environment]::GetFolderPath("Desktop")
$shortcut = Join-Path $desktop "Spider Trade.lnk"
$shell = New-Object -ComObject WScript.Shell
$link = $shell.CreateShortcut($shortcut)
$link.TargetPath = $start
$link.WorkingDirectory = $Root
$link.WindowStyle = 1
$link.Description = "Start Spider Trade"
$link.Save()
Say "Desktop icon: $shortcut"

Say ""
Say "Starting the linker and the desk."
Start-Process -FilePath $start
Say "Done."
Say "The desk is http://127.0.0.1:8080/"
Say "Next time, run $start"
Say "Logins stay on this machine. The EA is still the only program that can send an order."
exit 0
