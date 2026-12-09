; Registers the elevated "Zapret" scheduled task at install time, so the toggle
; works right away without a UAC prompt. Runs only when the installer is
; elevated (per-machine install); for per-user installs registration fails
; harmlessly here and the app repairs the task on the first toggle.

!macro customInstall
  IfFileExists "$INSTDIR\resources\app\zapret-task-register.ps1" 0 +2
    nsExec::ExecToLog 'powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$INSTDIR\resources\app\zapret-task-register.ps1"'
    Pop $0
!macroend

!macro customUnInstall
  nsExec::ExecToLog 'schtasks.exe /delete /tn IslandZapretToggle /f'
  Pop $0
!macroend