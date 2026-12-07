; Installer page "Uruchamiaj razem z Windows". The choice goes to $INSTDIR\autostart-choice ("1"/"0"),
; which main.js reads on its first start, saves to settings.login and deletes. A silent install (update) writes nothing.
!ifndef BUILD_UNINSTALLER
  !include nsDialogs.nsh
  Var AutoStartBox
  Var AutoStart

  !macro customPageAfterChangeDir
    Page custom AutoStartPage AutoStartLeave
    ; defined here, not at include time: MUI is loaded only by now

  Function AutoStartPage
    !insertmacro MUI_HEADER_TEXT "Opcje" "Wybierz, jak ma działać nimbar."
    nsDialogs::Create 1018
    Pop $0
    ${NSD_CreateCheckbox} 0 0 100% 12u "Uruchamiaj nimbar razem z Windows"
    Pop $AutoStartBox
    ; preselect when it already starts with Windows (reinstall)
    ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "nimbar"
    ${If} $0 != ""
      ${NSD_Check} $AutoStartBox
    ${EndIf}
    nsDialogs::Show
  FunctionEnd

  Function AutoStartLeave
    ${NSD_GetState} $AutoStartBox $AutoStart
  FunctionEnd
  !macroend

  !macro customInstall
    ${IfNot} ${Silent}
      FileOpen $0 "$INSTDIR\autostart-choice" w
      ${If} $AutoStart == ${BST_CHECKED}
        FileWrite $0 "1"
        WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "nimbar" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}"'
      ${Else}
        FileWrite $0 "0"
        DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "nimbar"
      ${EndIf}
      FileClose $0
    ${EndIf}
  !macroend
!endif

; Uninstall: drop the "launch with Windows" entry that main.js writes, but not when an update runs the old uninstaller.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "nimbar"
    Delete "$INSTDIR\autostart-choice"
  ${endIf}
!macroend
