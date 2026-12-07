# focus-source.ps1 — поднять окно приложения-источника SMTC.
# Клик по капельке вызывает этот скрипт с AUMID/именем источника.
# Сначала ищем уже запущенный процесс и разворачиваем его; для UWP,
# которого нет в процессах, активируем через shell:AppsFolder.

param(
  [string]$AppId = '',
  [string]$Name = ''
)

$ErrorActionPreference = 'SilentlyContinue'

Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class WinFocus {
  [DllImport("user32.dll")]
  public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")]
  public static extern bool SetForegroundWindow(IntPtr hWnd);
}
"@

Add-Type -AssemblyName Microsoft.VisualBasic

$id = "$AppId".ToLowerInvariant()

# AUMID → имена процессов. Явные соответствия надёжнее, чем разбор строки.
$candidates = @()
if ($id -match 'msedge') { $candidates = @('msedge') }
elseif ($id -match 'chrome') { $candidates = @('chrome') }
elseif ($id -match 'firefox') { $candidates = @('firefox') }
elseif ($id -match 'spotify') { $candidates = @('Spotify') }
elseif ($id -match 'zunemusic|music\.ui') { $candidates = @('Music.UI') }
elseif ($id -match 'wmplayer') { $candidates = @('wmplayer') }
elseif ($id -match 'vlc') { $candidates = @('vlc') }
elseif ($id -match 'foobar') { $candidates = @('foobar2000') }
elseif ($id -match 'aimp') { $candidates = @('AIMP') }
elseif ($id -match 'tidal') { $candidates = @('TIDAL') }
elseif ($id -match 'yandex') { $candidates = @('YandexMusic', 'Яндекс Музыка') }
elseif ($id -match 'apple|itunes') { $candidates = @('AppleMusic', 'iTunes') }

$procs = @()
foreach ($name in $candidates) {
  $procs += Get-Process -Name $name -ErrorAction SilentlyContinue
}

# Неизвестный источник: ищем процесс по дружественному имени или заголовку.
if (-not $procs -and $Name) {
  $procs = Get-Process |
    Where-Object {
      $_.MainWindowHandle -ne 0 -and
      ($_.ProcessName -like "*$Name*" -or $_.MainWindowTitle -like "*$Name*")
    }
}

$procs = $procs | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1

if ($procs) {
  [WinFocus]::ShowWindow($procs.MainWindowHandle, 9) | Out-Null # SW_RESTORE

  try {
    [Microsoft.VisualBasic.Interaction]::AppActivate($procs.Id)
  } catch {}

  [WinFocus]::SetForegroundWindow($procs.MainWindowHandle) | Out-Null
  exit 0
}

# UWP: процесса с окном может не быть, активируем по AUMID.
if ($AppId -match '!') {
  Start-Process explorer.exe "shell:AppsFolder\$AppId"
}
