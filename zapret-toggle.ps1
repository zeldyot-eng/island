# Island "Zapret" helper. Runs elevated through the IslandZapretToggle task.
# The desired state ("on"/"off") is written by main.js to island-zapret-target.txt,
# so repeated or delayed runs are idempotent and never flip winws back.
$ErrorActionPreference = 'SilentlyContinue'

$log = Join-Path $env:TEMP 'island-zapret.log'
function Log($m) {
  try { ('{0} {1}' -f (Get-Date).ToString('HH:mm:ss'), $m) | Out-File -Append -FilePath $log -Encoding utf8 } catch {}
}

function WinwsCount {
  return @(Get-Process winws -ErrorAction SilentlyContinue).Count
}

# The bat launcher: while it is alive it may still run its "start winws" line.
$script:BatLeaf = 'general (ALT10).bat'
function BatLaunchers {
  $leaf = $script:BatLeaf
  return @(Get-CimInstance Win32_Process -Filter "Name='cmd.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -and $_.CommandLine.IndexOf($leaf, [System.StringComparison]::OrdinalIgnoreCase) -ge 0 })
}

# winws is started with `start /min`, so it gets its own console window
# ("zapret: general (ALT10)"). Hide it for good, including its conhost.
Add-Type @"
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class IslandWinHide {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowTextW(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int nCmdShow);

  public static int Hide(string[] pids, string titlePrefix) {
    int hidden = 0;
    EnumWindows((h, l) => {
      uint pid;
      GetWindowThreadProcessId(h, out pid);
      var sb = new StringBuilder(512);
      GetWindowTextW(h, sb, 512);
      string title = sb.ToString();
      bool byTitle = title.StartsWith(titlePrefix, StringComparison.OrdinalIgnoreCase);
      bool byPid = Array.IndexOf(pids, pid.ToString()) >= 0;
      if (byTitle || byPid) { ShowWindow(h, 0); hidden++; }
      return true;
    }, IntPtr.Zero);
    return hidden;
  }
}
"@

function Hide-ZapretWindows {
  $pids = @()
  foreach ($w in @(Get-Process winws -ErrorAction SilentlyContinue)) {
    $pids += [string]$w.Id
    foreach ($c in @(Get-CimInstance Win32_Process -Filter ("ParentProcessId=" + $w.Id) -ErrorAction SilentlyContinue)) {
      $pids += [string]$c.ProcessId
    }
  }
  if ($pids.Count -gt 0) {
    [void][IslandWinHide]::Hide($pids, 'zapret:')
  }
}

function Stop-Zapret {
  & taskkill /IM winws.exe /F 2>$null | Out-Null
  foreach ($p in BatLaunchers) {
    & taskkill /PID $p.ProcessId /T /F 2>$null | Out-Null
  }
}

# Only one helper may run at a time.
$mutex = New-Object System.Threading.Mutex($false, 'Local\IslandZapretMutex')
$null = $mutex.WaitOne(20000)

$targetFile = Join-Path $env:TEMP 'island-zapret-target.txt'
$target = ''
if (Test-Path -LiteralPath $targetFile) {
  $target = (Get-Content -LiteralPath $targetFile -Raw).Trim().ToLower()
}
if ($target -notin @('on', 'off')) {
  $target = if ((WinwsCount) -gt 0) { 'off' } else { 'on' }
}
Log ('run; target=' + $target + '; winws=' + (WinwsCount))

# The bat is chosen by the user in the app settings; main.js leaves the
# resolved path in this hint file. Elevated runs cannot read app settings,
# so the hint is the source of truth. Empty hint = auto-discovery.
$bat = $null
$hintFile = Join-Path $env:TEMP 'island-zapret-bat.txt'
if (Test-Path -LiteralPath $hintFile) {
  # Hint is written by main.js as UTF-8; read it as UTF-8 so the Cyrillic
  # path survives (PS 5.1 default ANSI garbles it, Test-Path then fails).
  $hint = (Get-Content -LiteralPath $hintFile -Raw -Encoding UTF8 -ErrorAction SilentlyContinue)
  if ($hint) { $hint = $hint.Trim().TrimStart([char]0xFEFF).Trim() }
  if ($hint -and (Test-Path -LiteralPath $hint -PathType Leaf)) { $bat = $hint }
}
if ($bat) { $script:BatLeaf = Split-Path -Leaf $bat }

# Locate the bat without embedding Cyrillic literals (matched with wildcards).
if (-not $bat) {
  foreach ($root in @(
    (Join-Path $env:USERPROFILE 'OneDrive'),
    (Join-Path $env:USERPROFILE 'Documents'),
    (Join-Path $env:USERPROFILE 'Downloads'),
    (Join-Path $env:USERPROFILE 'Desktop')
  )) {
    if (-not (Test-Path -LiteralPath $root)) { continue }
    $found = Get-ChildItem -LiteralPath $root -Filter 'general (ALT10).bat' -File -Recurse -Depth 5 -ErrorAction SilentlyContinue |
      Select-Object -First 1
    if ($found) { $bat = $found.FullName; break }
  }
}

# Fallback for the legacy OneDrive layout.
if (-not $bat) {
  $pattern = Join-Path $env:USERPROFILE 'OneDrive\*\*\*\general (ALT10).bat'
  $bat = (Get-ChildItem -Path $pattern -File -ErrorAction SilentlyContinue | Select-Object -First 1).FullName
}

if ($target -eq 'off') {
  if ((WinwsCount) -gt 0 -or (BatLaunchers).Count -gt 0) {
    Log 'stopping'
    Stop-Zapret
  }
  # Verify it stays down (a late `start winws` must not survive).
  for ($i = 0; $i -lt 5; $i++) {
    Start-Sleep -Milliseconds 600
    if ((WinwsCount) -gt 0) { Stop-Zapret }
  }
  Log ('off done; winws=' + (WinwsCount))
  $mutex.ReleaseMutex()
  exit 0
}

if ((WinwsCount) -gt 0) {
  Log 'already running'
  Hide-ZapretWindows
  $mutex.ReleaseMutex()
  exit 0
}

if (-not $bat -or -not (Test-Path -LiteralPath $bat)) {
  Log 'bat not found, abort'
  $mutex.ReleaseMutex()
  exit 1
}

Log 'starting bat hidden'
Start-Process -FilePath $env:ComSpec -ArgumentList '/c', ('"' + $bat + '"') `
  -WorkingDirectory (Split-Path -Parent $bat) -WindowStyle Hidden

# Wait for winws; abort at once if the desired state changed to "off".
$deadline = (Get-Date).AddSeconds(45)
while ((Get-Date) -lt $deadline) {
  Start-Sleep -Milliseconds 300

  $now = ''
  if (Test-Path -LiteralPath $targetFile) {
    $now = (Get-Content -LiteralPath $targetFile -Raw).Trim().ToLower()
  }
  if ($now -eq 'off') {
    Log 'target changed to off while starting'
    Stop-Zapret
    break
  }

  if ((WinwsCount) -gt 0) { break }
}

# Hide the console window of winws (may appear a moment after the process).
for ($i = 0; $i -lt 12; $i++) {
  Hide-ZapretWindows
  Start-Sleep -Milliseconds 250
}

Log ('on done; winws=' + (WinwsCount))
$mutex.ReleaseMutex()
