param(
  [int] $WebPort = 4173,
  [int] $ApiPort = 8787
)

$ports = @($WebPort, $ApiPort)
$ancestors = @()
$cur = $PID
while ($cur) {
  $ancestors += $cur
  $p = Get-CimInstance Win32_Process -Filter "ProcessId=$cur" -ErrorAction SilentlyContinue
  if (-not $p) { break }
  $cur = $p.ParentProcessId
}

$targets = [System.Collections.Generic.HashSet[int]]::new()
$listeners = @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue |
  Where-Object { $ports -contains $_.LocalPort } |
  Select-Object -ExpandProperty OwningProcess)
foreach ($pidValue in $listeners) {
  if ($pidValue -and ($ancestors -notcontains $pidValue)) { [void] $targets.Add($pidValue) }
}

$pattern = 'subtrack|scripts[\\/]dev\.mjs|server[\\/]index\.ts|vite\.js|npm-cli\.js'
$all = @(Get-CimInstance Win32_Process)
foreach ($proc in $all) {
  if ($ancestors -contains $proc.ProcessId) { continue }
  if (-not $proc.CommandLine) { continue }
  $cmd = $proc.CommandLine.ToLowerInvariant()
  $isNodeish = $proc.Name -in @('node.exe', 'cmd.exe')
  if (-not $isNodeish) { continue }
  $isSubtrackDev = $cmd -match $pattern -and (
    $cmd -match 'subtrack' -or
    $cmd -match "--port\s+$WebPort" -or
    $cmd -match ":$WebPort" -or
    $cmd -match 'scripts[\\/]dev\.mjs' -or
    $cmd -match 'server[\\/]index\.ts'
  )
  if ($isSubtrackDev) { [void] $targets.Add($proc.ProcessId) }
}

# Include descendant processes of everything we are about to stop.
$changed = $true
while ($changed) {
  $changed = $false
  foreach ($proc in $all) {
    if ($targets.Contains($proc.ProcessId)) { continue }
    if ($targets.Contains([int] $proc.ParentProcessId)) {
      [void] $targets.Add($proc.ProcessId)
      $changed = $true
    }
  }
}

foreach ($procId in $targets) {
  try {
    Stop-Process -Id $procId -Force -ErrorAction Stop
  } catch {
    # The process may have exited already.
  }
}

for ($i = 0; $i -lt 20; $i++) {
  $stillListening = @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue |
    Where-Object { $ports -contains $_.LocalPort })
  if ($stillListening.Count -eq 0) { break }
  Start-Sleep -Milliseconds 250
}
