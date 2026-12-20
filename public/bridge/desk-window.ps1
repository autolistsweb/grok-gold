Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$form = New-Object System.Windows.Forms.Form
$form.Text = "Spider Trade"
$form.Size = New-Object System.Drawing.Size(760, 540)
$form.StartPosition = "CenterScreen"
$form.Font = New-Object System.Drawing.Font("Segoe UI", 10)

$status = New-Object System.Windows.Forms.Label
$status.AutoSize = $false
$status.Location = New-Object System.Drawing.Point(16, 12)
$status.Size = New-Object System.Drawing.Size(710, 44)
$status.Text = "Checking the local servers..."

$list = New-Object System.Windows.Forms.ListBox
$list.Location = New-Object System.Drawing.Point(16, 64)
$list.Size = New-Object System.Drawing.Size(710, 410)
$list.Font = New-Object System.Drawing.Font("Consolas", 10)

$form.Controls.Add($status)
$form.Controls.Add($list)

function Probe([int]$Port, [string]$Path) {
  try {
    $res = Invoke-WebRequest -UseBasicParsing "http://127.0.0.1:$Port$Path" -TimeoutSec 1
    return $res.Content
  } catch {
    return $null
  }
}

$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 2000
$timer.Add_Tick({
  $rows = New-Object System.Collections.Generic.List[string]
  $desk = Probe 8080 "/"
  $rows.Add($(if ($desk) { "Desk server 127.0.0.1:8080 is up" } else { "Desk server 127.0.0.1:8080 is down" }))
  foreach ($port in 17840, 17842) {
    $body = Probe $port "/status"
    $rows.Add($(if ($body) { "Linker 127.0.0.1:$port is up" } else { "Linker 127.0.0.1:$port is down" }))
  }
  $quotes = Probe 17842 "/quotes"
  if (-not $quotes) { $quotes = Probe 17840 "/quotes" }
  if ($quotes) {
    try {
      $parsed = $quotes | ConvertFrom-Json
      foreach ($tick in @($parsed.ticks)) {
        $rows.Add(("{0}  bid {1}  ask {2}" -f $tick.symbol, $tick.bid, $tick.ask))
      }
    } catch {}
  }
  $mesh = Probe 17842 "/mesh"
  if (-not $mesh) { $mesh = Probe 17840 "/mesh" }
  if ($mesh) {
    try {
      $parsed = $mesh | ConvertFrom-Json
      foreach ($line in @($parsed.lines)) {
        $rows.Add(("{0}  {1}" -f $line.kind, $line.text))
      }
    } catch {}
  }
  if ($rows.Count -le 3) { $rows.Add("No quotes or outcomes yet. The expert prints those when it is on a chart.") }
  $status.Text = "Standalone window. Nothing is opened in a browser.  " + (Get-Date -Format "HH:mm:ss")
  $list.BeginUpdate()
  $list.Items.Clear()
  foreach ($row in $rows) { [void]$list.Items.Add($row) }
  $list.EndUpdate()
})
$timer.Start()
[void]$form.ShowDialog()
$timer.Stop()
