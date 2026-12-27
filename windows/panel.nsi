; Installs "Detailing Panel" for the current user: opens the panel in its own Edge (or Chrome) window.
; Edge keeps the passkey sign-in and notifications working. Build: makensis windows/panel.nsi
Unicode true
!include LogicLib.nsh
!define NAME "Detailing Panel"
!define URL "https://piotr-ostrowski-autodetailing.de/panel/"
!define UNINST "Software\Microsoft\Windows\CurrentVersion\Uninstall\DetailingPanel"
Name "${NAME}"
!ifndef OUT
  !define OUT "Detailing-Panel-Setup.exe"
!endif
OutFile "${OUT}"
Icon "panel.ico"
UninstallIcon "panel.ico"
InstallDir "$LOCALAPPDATA\DetailingPanel"
RequestExecutionLevel user
LoadLanguageFile "${NSISDIR}\Contrib\Language files\Polish.nlf"
VIProductVersion "1.0.0.0"
VIAddVersionKey "ProductName" "${NAME}"
VIAddVersionKey "FileDescription" "${NAME}"
VIAddVersionKey "FileVersion" "1.0"
VIAddVersionKey "LegalCopyright" "Piotr Ostrowski Auto Detailing"
Page instfiles
UninstPage uninstConfirm
UninstPage instfiles
AutoCloseWindow true

!macro FindBrowser EXE
  ${If} $0 == ""
    ReadRegStr $0 HKLM "Software\Microsoft\Windows\CurrentVersion\App Paths\${EXE}" ""
  ${EndIf}
  ${If} $0 == ""
    ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\App Paths\${EXE}" ""
  ${EndIf}
!macroend

Section
  StrCpy $0 ""
  !insertmacro FindBrowser "msedge.exe"
  !insertmacro FindBrowser "chrome.exe"
  ${If} $0 == ""
    MessageBox MB_ICONSTOP "Zainstaluj najpierw przeglądarkę Microsoft Edge albo Google Chrome." /SD IDOK
    Abort
  ${EndIf}
  SetOutPath "$INSTDIR"
  File "panel.ico"
  WriteUninstaller "$INSTDIR\Odinstaluj.exe"
  CreateShortcut "$DESKTOP\${NAME}.lnk" "$0" "--app=${URL}" "$INSTDIR\panel.ico"
  CreateShortcut "$SMPROGRAMS\${NAME}.lnk" "$0" "--app=${URL}" "$INSTDIR\panel.ico"
  WriteRegStr HKCU "${UNINST}" "DisplayName" "${NAME}"
  WriteRegStr HKCU "${UNINST}" "DisplayIcon" "$INSTDIR\panel.ico"
  WriteRegStr HKCU "${UNINST}" "Publisher" "Piotr Ostrowski Auto Detailing"
  WriteRegStr HKCU "${UNINST}" "DisplayVersion" "1.0"
  WriteRegStr HKCU "${UNINST}" "UninstallString" '"$INSTDIR\Odinstaluj.exe"'
  WriteRegDWORD HKCU "${UNINST}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINST}" "NoRepair" 1
  ${IfNot} ${Silent}
    Exec '"$0" --app=${URL}'
  ${EndIf}
SectionEnd

Section "Uninstall"
  Delete "$DESKTOP\${NAME}.lnk"
  Delete "$SMPROGRAMS\${NAME}.lnk"
  Delete "$INSTDIR\panel.ico"
  Delete "$INSTDIR\Odinstaluj.exe"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "${UNINST}"
SectionEnd
