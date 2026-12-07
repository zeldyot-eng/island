# smtc.ps1 — мост к Windows SMTC (Windows.Media.Control).
# Особенности PowerShell/WinRT:
#  - асинхронные операции WinRT приходится «ожидать» вручную через AsTask;
#  - события SMTC надёжнее заменить частым опросом (450 мс) — для UI это незаметно;
#  - stdin в PowerShell 5 блокируется, поэтому команды читаются из файла,
#    путь к которому передаётся первым аргументом.
#
# stdout: одна JSON-строка на обновление.
# командный файл: play | pause | toggle | next | prev | seek:<миллисекунды>

param([string]$CommandFile, [int]$ExcludePid = 0)

$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8

Add-Type -AssemblyName System.Runtime.WindowsRuntime
[Windows.Storage.Streams.IInputStream, Windows.Storage, ContentType = WindowsRuntime] | Out-Null

# Определяем fullscreen по геометрии активного окна. SHQueryUserNotificationState
# в MTA-процессе PowerShell может падать с access violation, поэтому сравниваем
# прямоугольник foreground-окна с границами его монитора.
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class FullscreenCheck {
  [StructLayout(LayoutKind.Sequential)]
  public struct RECT { public int Left, Top, Right, Bottom; }

  [StructLayout(LayoutKind.Sequential)]
  public struct MONITORINFO {
    public int cbSize;
    public RECT rcMonitor;
    public RECT rcWork;
    public uint dwFlags;
  }

  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr hwnd, uint flags);
  [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr monitor, ref MONITORINFO info);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr hWnd, int nIndex);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr hWnd, System.Text.StringBuilder name, int max);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr hWnd);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("shell32.dll")] static extern int SHQueryUserNotificationState(out int state);

  const int GWL_STYLE = -16;
  const int WS_MAXIMIZE = 0x01000000;

  /* Окна нашего приложения (остров, панель, Task View) не должны
   * считаться полноэкранной игрой. */
  public static int ExcludePid = 0;

  /* Последнее чужое активное окно. Когда фокус забирает наш оверлей
   * (остров или панель), foreground становится нашим окном. Если в этот
   * момент вернуть «не fullscreen», main решит, что игра закончилась, и
   * покажет остров ПОВЕРХ игры — игра теряет эксклюзивный fullscreen и
   * уходит в фон (Steam: «игра уже запущена»). Поэтому при нашем фокусе
   * продолжаем оценивать окно, активное до этого. */
  public static long LastForeign = 0;

  static bool IsFullscreenHandle(IntPtr window) {
    if (window == IntPtr.Zero) return false;
    if (!IsWindow(window) || !IsWindowVisible(window)) return false;

    // Рабочий стол и оболочка занимают весь монитор, но полноэкранным
    // приложением не являются.
    System.Text.StringBuilder cls = new System.Text.StringBuilder(256);
    GetClassName(window, cls, cls.Capacity);
    string name = cls.ToString();
    if (name == "Progman" || name == "WorkerW" || name == "Shell_TrayWnd") return false;

    /* Главный сигнал — состояние уведомлений Windows. QUNS_BUSY (2) и
     * QUNS_RUNNING_D3D_FULL_SCREEN (3) означают настоящее полноэкранное
     * приложение. Развёрнутое окно даёт ACCEPTS_NOTIFICATIONS (5), даже
     * если панель задач скрыта и окно занимает весь монитор. */
    int quns;
    if (SHQueryUserNotificationState(out quns) == 0 && (quns == 2 || quns == 3))
      return true;

    // Развёрнутое окно (WS_MAXIMIZE) — не полноэкранный режим, даже если
    // скрытая панель задач позволяет ему занимать весь монитор.
    if ((GetWindowLong(window, GWL_STYLE) & WS_MAXIMIZE) != 0) return false;

    RECT windowRect;
    if (!GetWindowRect(window, out windowRect)) return false;

    // MONITOR_DEFAULTTONEAREST = 2
    IntPtr monitor = MonitorFromWindow(window, 2);
    if (monitor == IntPtr.Zero) return false;

    MONITORINFO info = new MONITORINFO();
    info.cbSize = Marshal.SizeOf(info);
    if (!GetMonitorInfo(monitor, ref info)) return false;

    // Допуск 2 px: некоторые плееры оставляют тонкую рамку.
    return windowRect.Left   <= info.rcMonitor.Left + 2 &&
           windowRect.Top    <= info.rcMonitor.Top + 2 &&
           windowRect.Right  >= info.rcMonitor.Right - 2 &&
           windowRect.Bottom >= info.rcMonitor.Bottom - 2;
  }

  public static bool IsFullscreen() {
    IntPtr window = GetForegroundWindow();
    if (window == IntPtr.Zero) return false;

    uint pid;
    GetWindowThreadProcessId(window, out pid);

    if (ExcludePid > 0 && pid == (uint)ExcludePid) {
      // Фокус у нашего оверлея — не меняем решение о fullscreen.
      if (LastForeign == 0) return false;
      window = new IntPtr(LastForeign);
      if (!IsWindow(window) || !IsWindowVisible(window)) return false;
    } else {
      LastForeign = window.ToInt64();
    }

    return IsFullscreenHandle(window);
  }
}
"@

function Test-Fullscreen {
  try {
    return [FullscreenCheck]::IsFullscreen()
  } catch {
    return $false
  }
}

# Окна приложения-оболочки не считаем полноэкранной игрой.
try { [FullscreenCheck]::ExcludePid = $ExcludePid } catch {}

# AsStreamForRead(IInputStream) не вызывается из PowerShell напрямую для
# WinRT-объекта (System.__ComObject). Берём MethodInfo и вызываем рефлексией —
# это единственный рабочий способ вытащить байты обложки SMTC.
$script:asStreamForRead = ([System.IO.WindowsRuntimeStreamExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsStreamForRead' -and
  $_.GetParameters().Count -eq 1 -and
  $_.GetParameters()[0].ParameterType -eq [Windows.Storage.Streams.IInputStream]
} | Select-Object -First 1)

function Save-SmtcThumbnail($ThumbnailRef, $TargetPath) {
  $stream = Await `
    ($ThumbnailRef.OpenReadAsync()) `
    ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])

  $iid = [Windows.Storage.Streams.IInputStream].GUID
  $unknown = [System.Runtime.InteropServices.Marshal]::GetIUnknownForObject($stream)
  $inputPtr = [IntPtr]::Zero

  try {
    $hr = [System.Runtime.InteropServices.Marshal]::QueryInterface($unknown, [ref]$iid, [ref]$inputPtr)
    if ($hr -ne 0 -or $inputPtr -eq [IntPtr]::Zero) { return $false }

    $input = [System.Runtime.InteropServices.Marshal]::GetObjectForIUnknown($inputPtr)
    $netStream = $script:asStreamForRead.Invoke($null, @($input))
    $memory = New-Object System.IO.MemoryStream
    $netStream.CopyTo($memory)

    $bytes = $memory.ToArray()
    if ($bytes.Length -lt 16) { return $false }

    [System.IO.File]::WriteAllBytes($TargetPath, $bytes)
    return $true
  } finally {
    if ($inputPtr -ne [IntPtr]::Zero) { [System.Runtime.InteropServices.Marshal]::Release($inputPtr) | Out-Null }
    [System.Runtime.InteropServices.Marshal]::Release($unknown) | Out-Null
  }
}

function Await($WinRtTask, $ResultType) {
  $asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and
    $_.GetParameters().Count -eq 1 -and
    $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
  })[0]

  $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
  $netTask = $asTask.Invoke($null, @($WinRtTask))
  $netTask.Wait(-1) | Out-Null
  $netTask.Result
}

[Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime] | Out-Null

$manager = Await `
  ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) `
  ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])

if ($null -eq $manager) {
  '{"hasSession":false}'
  exit 1
}

$stdin = [Console]::In
$lastPayload = ''

# Куда складывать обложки. Node потом читает файл и отдаёт в UI.
$artworkDir = if ($CommandFile) {
  Join-Path (Split-Path -Parent $CommandFile) 'smtc-artwork'
} else {
  Join-Path $env:TEMP 'dynamic-island-smtc-artwork'
}
New-Item -ItemType Directory -Force -Path $artworkDir | Out-Null

$lastArtworkKey = ''
$lastArtworkFile = ''

while ($true) {
  # --- 1. Читаем команду из файла, если она есть ---
  if ($CommandFile -and (Test-Path -LiteralPath $CommandFile)) {
    $line = Get-Content -LiteralPath $CommandFile -Raw
    Remove-Item -LiteralPath $CommandFile -Force

    if ($line) {
      $session = $manager.GetCurrentSession()
      if ($session) {
        try {
          switch -Regex ($line.Trim()) {
            '^play$'   { Await ($session.TryPlayAsync())   ([bool]) | Out-Null }
            '^pause$'  { Await ($session.TryPauseAsync())  ([bool]) | Out-Null }
            '^toggle$' { Await ($session.TryTogglePlayPauseAsync()) ([bool]) | Out-Null }
            '^next$'   { Await ($session.TrySkipNextAsync()) ([bool]) | Out-Null }
            '^prev$'   { Await ($session.TrySkipPreviousAsync()) ([bool]) | Out-Null }
            '^seek:(\d+)$' {
              # TryChangePlaybackPositionAsync принимает 100-нс тики.
              $ms = [int64]$matches[1]
              Await ($session.TryChangePlaybackPositionAsync([int64]($ms * 10000))) ([bool]) | Out-Null
            }
          }
        } catch {}
      }
    }
  }

  # --- 2. Снимаем состояние текущей сессии ---
  $fullscreen = Test-Fullscreen
  $state = @{
    hasSession = $false
    timestamp  = [int64]([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())
    fullscreen = $fullscreen
  }

  $session = $manager.GetCurrentSession()
  if ($session) {
    try {
      $props = Await `
        ($session.TryGetMediaPropertiesAsync()) `
        ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
      $info = $session.GetPlaybackInfo()
      $timeline = $session.GetTimelineProperties()

      $status = "$($info.PlaybackStatus)" # Closed / Opened / Changing / Stopped / Playing / Paused
      $startMs = [double]$timeline.StartTime.TotalMilliseconds
      $endMs = [double]$timeline.EndTime.TotalMilliseconds
      $positionMs = [double]$timeline.Position.TotalMilliseconds
      $durationMs = [Math]::Max(0, $endMs - $startMs)

      $controls = $info.Controls

      # --- обложка: сохраняем байты в файл при смене трека ---
      $artworkKey = "$($props.Title)|$($props.Artist)|$($props.AlbumTitle)"
      if ($artworkKey -ne $lastArtworkKey) {
        $lastArtworkKey = $artworkKey
        $lastArtworkFile = ''

        try {
          if ($props.Thumbnail) {
            $sha = [System.Security.Cryptography.SHA1]::Create()
            $hashBytes = $sha.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($artworkKey))
            $hash = [BitConverter]::ToString($hashBytes).Replace('-', '').ToLower()
            $target = Join-Path $artworkDir ($hash + '.img')

            if (Test-Path -LiteralPath $target) {
              $lastArtworkFile = $target
            } elseif (Save-SmtcThumbnail $props.Thumbnail $target) {
              $lastArtworkFile = $target
            }
          }
        } catch {}

        # Не копим мусор: храним только последние 24 обложки.
        try {
          $old = Get-ChildItem -LiteralPath $artworkDir -File -ErrorAction SilentlyContinue |
            Sort-Object LastWriteTime -Descending |
            Select-Object -Skip 24
          foreach ($file in $old) {
            Remove-Item -LiteralPath $file.FullName -Force -ErrorAction SilentlyContinue
          }
        } catch {}
      }
      $artworkFile = $lastArtworkFile

      $state = @{
        hasSession = $true
        timestamp  = [int64]([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())
        title      = "$($props.Title)"
        artist     = "$($props.Artist)"
        album      = "$($props.AlbumTitle)"
        status     = $status
        position   = $positionMs
        duration   = $durationMs
        appId      = "$($session.SourceAppUserModelId)"
        fullscreen = $fullscreen
        artworkFile = $artworkFile
        canPlay    = [bool]$controls.IsPlayEnabled
        canPause   = [bool]$controls.IsPauseEnabled
        canNext    = [bool]$controls.IsNextEnabled
        canPrev    = [bool]$controls.IsPreviousEnabled
        canSeek    = ($durationMs -gt 0)
      }
    } catch {}
  }

  $payload = $state | ConvertTo-Json -Compress
  if ($payload -ne $lastPayload) {
    $lastPayload = $payload
    [Console]::Out.WriteLine($payload)
    [Console]::Out.Flush()
  }

  # Пока есть активная сессия — опрашиваем часто (метаданные, позиция и
  # статус должны приходить быстро). Без сессии (тишина, что бывает
  # большую часть времени) снижаем частоту вдвое — цикл всё равно нужен,
  # чтобы ловить появление музыки и fullscreen-режим, но WinRT в тишине
  # почти не трогаем. 1000 мс оставляет появление трека отзывчивым.
  $sleepMs = if ($state.hasSession) { 480 } else { 1000 }
  Start-Sleep -Milliseconds $sleepMs
}
