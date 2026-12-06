; Uninstall: drop the "launch with Windows" entry that main.js writes, but not when an update runs the old uninstaller.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "nimbar"
  ${endIf}
!macroend
