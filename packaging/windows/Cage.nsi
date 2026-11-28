Unicode true
RequestExecutionLevel user
; Per-file decompression avoids a full payload copy in the system TEMP drive.
SetCompressor lzma
SetCompressorDictSize 32
ManifestDPIAware true
ManifestSupportedOS all

!include MUI2.nsh
!define MUI_ICON "Cage.ico"
!define MUI_UNICON "Cage.ico"
!include LogicLib.nsh
!include FileFunc.nsh
!include x64.nsh
!include WinVer.nsh
!include nsDialogs.nsh

!ifndef APP_DIR
  !error "APP_DIR is required"
!endif
!ifndef VERSION
  !error "VERSION is required"
!endif
!ifndef VERSION_NUMERIC
  !error "VERSION_NUMERIC is required"
!endif
!ifndef OUTPUT_FILE
  !error "OUTPUT_FILE is required"
!endif

!define APP_ID "io.github.lee-xeo.claude-cage"
!define UNINSTALL_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\ClaudeCage"
!define WEBVIEW2_APP_ID "{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
Name "Cage ${VERSION}"
OutFile "${OUTPUT_FILE}"
InstallDir "$LOCALAPPDATA\Programs\Cage"
InstallDirRegKey HKCU "${UNINSTALL_KEY}" "InstallLocation"
VIProductVersion "${VERSION_NUMERIC}"
VIAddVersionKey /LANG=1033 "ProductName" "Cage"
VIAddVersionKey /LANG=1033 "ProductVersion" "${VERSION}"
VIAddVersionKey /LANG=1033 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=1033 "FileDescription" "Cage Windows Installer"
VIAddVersionKey /LANG=1033 "LegalCopyright" "Cage contributors"

!ifdef SIGN_SCRIPT
  !uninstfinalize '"${SIGN_PWSH}" -NoProfile -File "${SIGN_SCRIPT}" -Path "%1"' = 0
!endif

!define MUI_ABORTWARNING
!define MUI_LANGDLL_ALLLANGUAGES
!define MUI_LANGDLL_WINDOWTITLE "Cage"
!define MUI_LANGDLL_INFO "$(CageInstallerLanguage)"
!define MUI_FINISHPAGE_RUN "$INSTDIR\Cage.exe"
!define MUI_FINISHPAGE_RUN_NOTCHECKED
!define MUI_FINISHPAGE_TEXT "$(CageFinishHelp)"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_LICENSE "${APP_DIR}/LICENSE.txt"
!define MUI_DIRECTORYPAGE_TEXT_TOP "$(CageDirectoryHelp)"
!insertmacro MUI_PAGE_DIRECTORY
Page custom ShortcutOptionsPage ShortcutOptionsLeave
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!include "CageInstallerOptions.nsh"
Var StageDir
Var BackupDir
Var ExistingInstall
Var DesktopShortcutControl
Var StartMenuShortcutsControl
Var InstallationMutex
Var TransactionRecord
Var PublishError
Var InstallPhase
Var InstallOutcome
Var HelperExit
Var DiagnosticArguments
Var CloseBackend
Var CloseHelperDir
Var CloseProof
Var CloseInteractive
Var ClosePipe
Var BrokerPid
Var InstallerSystemLanguage
Var BusyImage

!include "CageInstallerLanguages.nsh"
!include "CageInstallerLanguageSelection.nsh"

Function WriteInstallDiagnostic
  ${If} $DiagnosticFile != ""
    Push $2
    Push $3
    StrCpy $3 0
    IfErrors 0 +2
      StrCpy $3 1
    ClearErrors
    FileOpen $2 "$DiagnosticFile" w
    ${IfNot} ${Errors}
      ${If} $PublishError != ""
        FileWrite $2 '{"phase":"$InstallPhase","status":"$InstallOutcome","helperExit":"$HelperExit","win32Error":$PublishError}$\r$\n'
      ${Else}
        FileWrite $2 '{"phase":"$InstallPhase","status":"$InstallOutcome","helperExit":"$HelperExit"}$\r$\n'
      ${EndIf}
      FileClose $2
    ${EndIf}
    ${If} $3 == 1
      SetErrors
    ${Else}
      ClearErrors
    ${EndIf}
    Pop $3
    Pop $2
  ${EndIf}
FunctionEnd

!macro InstallPhase NAME
  StrCpy $InstallPhase "${NAME}"
  Call WriteInstallDiagnostic
!macroend

Function un.WriteInstallDiagnostic
  ${If} $DiagnosticFile != ""
    Push $2
    Push $3
    StrCpy $3 0
    IfErrors 0 +2
      StrCpy $3 1
    ClearErrors
    FileOpen $2 "$DiagnosticFile" w
    ${IfNot} ${Errors}
      FileWrite $2 '{"phase":"$InstallPhase","status":"$InstallOutcome","helperExit":"$HelperExit"}$\r$\n'
      FileClose $2
    ${EndIf}
    ${If} $3 == 1
      SetErrors
    ${Else}
      ClearErrors
    ${EndIf}
    Pop $3
    Pop $2
  ${EndIf}
FunctionEnd

!macro UninstallPhase NAME
  StrCpy $InstallPhase "${NAME}"
  Call un.WriteInstallDiagnostic
!macroend

!macro ReleaseInstallationMutex
  ${If} $InstallationMutex != ""
    System::Call 'kernel32::CloseHandle(p $InstallationMutex)'
    StrCpy $InstallationMutex ""
  ${EndIf}
!macroend

Function un.onUninstFailed
  StrCpy $InstallOutcome "failed"
  Call un.WriteInstallDiagnostic
FunctionEnd

Function un.onUninstSuccess
  StrCpy $InstallOutcome "success"
  !insertmacro UninstallPhase "completed"
FunctionEnd

Function .onInstFailed
  Call CloseBroker
  StrCpy $InstallOutcome "failed"
  Call WriteInstallDiagnostic
FunctionEnd

Function .onInstSuccess
  Call CloseBroker
  StrCpy $InstallOutcome "success"
  Call WriteInstallDiagnostic
FunctionEnd

!macro AbortTransaction MESSAGE
  !insertmacro ReleaseInstallationMutex
  Abort "${MESSAGE}"
!macroend

!macro AcquireInstallationMutex
  ; NSIS and UpdateInstaller both reject an existing named object and keep
  ; their handle until the transaction ends. No caller waits for ownership.
  System::Call 'kernel32::CreateMutexW(p 0, i 0, w "Global\Cage.Installation") p.r0 ?e'
  Pop $1
  ${If} $0 == 0
    SetErrorLevel 2
    !insertmacro AbortTransaction "$(CageSetupDetail0)"
  ${EndIf}
  StrCpy $InstallationMutex $0
  ${If} $1 == 183
    SetErrorLevel 2
    !insertmacro AbortTransaction "$(CageSetupDetail1)"
  ${EndIf}
!macroend

Function .onGUIEnd
  Call CloseBroker
  !insertmacro ReleaseInstallationMutex
FunctionEnd

Function un.onGUIEnd
  !insertmacro ReleaseInstallationMutex
FunctionEnd

Function LoadShortcutOptions
  ; Fresh installs enable both entries. Older installs inherit actual shortcuts.
  StrCpy $DesktopShortcut 1
  StrCpy $StartMenuShortcuts 1
  ReadRegStr $0 HKCU "${UNINSTALL_KEY}" "InstallLocation"
  ${If} $0 != ""
    StrCpy $DesktopShortcut 0
    StrCpy $StartMenuShortcuts 0
    ${If} ${FileExists} "$DESKTOP\Cage.lnk"
      StrCpy $DesktopShortcut 1
    ${EndIf}
    ${If} ${FileExists} "$SMPROGRAMS\Cage\Cage.lnk"
      StrCpy $StartMenuShortcuts 1
    ${EndIf}
  ${EndIf}
  ClearErrors
  ReadRegDWORD $0 HKCU "${UNINSTALL_KEY}" "DesktopShortcut"
  ${IfNot} ${Errors}
    StrCpy $DesktopShortcut $0
  ${EndIf}
  ClearErrors
  ReadRegDWORD $0 HKCU "${UNINSTALL_KEY}" "StartMenuShortcuts"
  ${IfNot} ${Errors}
    StrCpy $StartMenuShortcuts $0
  ${EndIf}
FunctionEnd

Function ShortcutOptionsPage
  !insertmacro MUI_HEADER_TEXT "$(CageShortcutsTitle)" "$(CageShortcutsHelp)"
  nsDialogs::Create 1018
  Pop $0
  ${If} $0 == error
    Abort
  ${EndIf}
  nsDialogs::SetRTL $(^RTL)
  ${NSD_CreateCheckbox} 0 8u 100% 16u "$(CageDesktopShortcut)"
  Pop $DesktopShortcutControl
  ${NSD_SetState} $DesktopShortcutControl $DesktopShortcut
  ${NSD_CreateCheckbox} 0 36u 100% 16u "$(CageStartMenuShortcuts)"
  Pop $StartMenuShortcutsControl
  ${NSD_SetState} $StartMenuShortcutsControl $StartMenuShortcuts
  ${NSD_OnBack} ShortcutOptionsLeave
  nsDialogs::Show
FunctionEnd

Function ShortcutOptionsLeave
  ${NSD_GetState} $DesktopShortcutControl $DesktopShortcut
  ${NSD_GetState} $StartMenuShortcutsControl $StartMenuShortcuts
FunctionEnd

Function SetDefaultInstallDirectory
  ${If} $CageInstallDirectory != ""
    StrCpy $INSTDIR $CageInstallDirectory
    Return
  ${EndIf}
  ; Keep upgrades in the registered location, including installations on C:.
  ReadRegStr $0 HKCU "${UNINSTALL_KEY}" "InstallLocation"
  ${If} $0 != ""
    StrCpy $INSTDIR $0
    Return
  ${EndIf}
  System::Call 'kernel32::GetDriveTypeW(w "D:\") i .r0'
  ${If} $0 == 3
    StrCpy $INSTDIR "D:\Cage"
  ${EndIf}
FunctionEnd

!macro CheckStopped FILE ID INSTALL
  ${If} ${FileExists} "$INSTDIR\${FILE}"
    ; An exiting process or a scanner can retain its image after controller handoff.
    StrCpy $3 0
    check_${ID}:
    System::Call 'kernel32::CreateFileW(w "$INSTDIR\${FILE}", i 0x40000000, i 0, p 0, i 3, i 0, p 0) p .r0 ?e'
    Pop $1
    ${If} $0 == -1
      ${If} $1 == 5
      ${OrIf} $1 == 32
      ${OrIf} $1 == 33
      ${OrIf} $1 == 1224
        ${If} $3 < 80
          ${If} $3 == 0
            DetailPrint "正在等待 ${FILE} 释放…"
          ${EndIf}
          Sleep 250
          IntOp $3 $3 + 1
          Goto check_${ID}
        ${EndIf}
      ${EndIf}
      StrCpy $HelperExit "${ID}_win32_$1"
!if ${INSTALL} == 1
      ${If} $DiagnosticFile == ""
        GetTempFileName $DiagnosticFile "$TEMP"
      ${EndIf}
      Call WriteInstallDiagnostic
      DetailPrint "安装诊断：$DiagnosticFile"
      MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "暂时无法替换 ${FILE}（Windows 错误 $1）。重试会再次检查并等待文件释放。" /SD IDCANCEL IDRETRY retry_replacement
      RMDir /r "$StageDir"
!else
      Call un.WriteInstallDiagnostic
!endif
      SetErrorLevel 2
      !insertmacro AbortTransaction "$(CageSetupStop)"
    ${EndIf}
    System::Call 'kernel32::CloseHandle(p r0)'
  ${EndIf}
!macroend

; Records the first busy image in $BusyImage and leaves the decision to the caller.
!macro ProbeStopped FILE
  ${If} $BusyImage == ""
  ${AndIf} ${FileExists} "$INSTDIR\${FILE}"
    ; Exclusive write access also detects images whose VM/controller has no window.
    ; Process exit can precede release of its executable's sharing lock.
    ; Retry sharing/lock violations briefly; never replace an image still in use.
    Push $1
    Push $2
    StrCpy $1 0
    ${Do}
      System::Call 'kernel32::CreateFileW(w "$INSTDIR\${FILE}", i 0x40000000, i 0, p 0, i 3, i 0, p 0) p .r0 ?e'
      Pop $2
      ${If} $0 != -1
        ${ExitDo}
      ${EndIf}
      ${If} $2 != 32
      ${AndIf} $2 != 33
        ${ExitDo}
      ${EndIf}
      IntOp $1 $1 + 1
      ${If} $1 >= 30
        ${ExitDo}
      ${EndIf}
      Sleep 100
    ${Loop}
    Pop $2
    Pop $1
    ${If} $0 == -1
      StrCpy $BusyImage "${FILE}"
    ${Else}
      System::Call 'kernel32::CloseHandle(p r0)'
    ${EndIf}
  ${EndIf}
!macroend

!macro ProbeApplicationStopped
  StrCpy $BusyImage ""
  !insertmacro ProbeStopped "Cage.exe"
  !insertmacro ProbeStopped "resources\cage.exe"
  !insertmacro ProbeStopped "resources\mihomo.exe"
  !insertmacro ProbeStopped "resources\runtime\qemu\qemu-system-x86_64.exe"
!macroend

Function .onInit
  !insertmacro CageSelectInstallerLanguage
  StrCpy $InstallerSystemLanguage $LANGUAGE
  StrCpy $InstallOutcome "running"
  StrCpy $HelperExit ""
  SetShellVarContext current
  SetRegView 64
  Call LoadShortcutOptions
  Call ParseCageInstallOptions
  ${If} $CloseWizardPid != ""
    ; Only close Cage in this instance. The original installer retains the
    ; transaction, registration, destination and shortcut choices.
    SetErrorLevel 2
    ${If} $CageOptionError == ""
    ${AndIf} $CageInstallDirectory == ""
    ${AndIf} $DiagnosticFile == ""
    ${AndIf} $UpdateMode == "0"
      Call RunElevatedClose
      SetErrorLevel $0
    ${EndIf}
    Quit
  ${EndIf}
  ${If} $CageOptionError != ""
    StrCpy $InstallPhase "parsing_arguments"
    StrCpy $InstallOutcome "failed"
    StrCpy $HelperExit "invalid_installer_arguments"
    Call WriteInstallDiagnostic
    MessageBox MB_ICONSTOP "$CageOptionError" /SD IDOK
    SetErrorLevel 2
    Quit
  ${EndIf}
  StrCpy $DiagnosticArguments ""
  ${If} $DiagnosticFile != ""
    StrCpy $DiagnosticArguments '-Diagnostics "$DiagnosticFile.helper.json"'
  ${EndIf}
  !insertmacro InstallPhase "initializing"
  ${IfNot} ${IsNativeAMD64}
    MessageBox MB_ICONSTOP "$(CageSetupArch)"
    SetErrorLevel 1633
    Quit
  ${EndIf}
  ReadRegStr $0 HKLM "SOFTWARE\Microsoft\Windows NT\CurrentVersion" "CurrentBuildNumber"
  ${If} $0 < 19045
    MessageBox MB_ICONSTOP "$(CageSetupWindows)"
    SetErrorLevel 1633
    Quit
  ${EndIf}
  Call SetDefaultInstallDirectory
  ${IfNot} ${Silent}
    Call StartCloseBroker
    ${If} $0 != 0
      ${If} $0 != 1223
        MessageBox MB_ICONSTOP "无法初始化 Windows 安装授权（$0）。"
      ${EndIf}
      SetErrorLevel $0
      Quit
    ${EndIf}
  ${EndIf}
  !insertmacro MUI_LANGDLL_DISPLAY
FunctionEnd

Function CheckDestination
  ${GetRoot} "$INSTDIR" $0
  ${If} $0 == ""
  ${OrIf} $INSTDIR == $0
  ${OrIf} $INSTDIR == "$0\"
    SetErrorLevel 2
    !insertmacro AbortTransaction "$(CageSetupDedicated)"
  ${EndIf}
  StrCpy $ExistingInstall "0"
  IfFileExists "$INSTDIR\Cage.install-id" existing
  ; IfFileExists with a wildcard also matches an empty directory.
  ${DirState} "$INSTDIR" $0
  ${If} $0 == 1
    Goto foreign
  ${EndIf}
  ${If} $0 == -1
  ${AndIf} ${FileExists} "$INSTDIR"
    Goto foreign
  ${EndIf}
  Goto done
  existing:
    FileOpen $0 "$INSTDIR\Cage.install-id" r
    FileRead $0 $1
    FileClose $0
    ${If} $1 != "${APP_ID}"
      Goto foreign
    ${EndIf}
    StrCpy $ExistingInstall "1"
    Goto done
  foreign:
    SetErrorLevel 2
    !insertmacro AbortTransaction "$(CageSetupOtherFiles)"
  done:
    ClearErrors
FunctionEnd

Function RestorePreservedFiles
  nsExec::ExecToStack '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "$PLUGINSDIR\installation-files.ps1" -Operation restore -Target "$BackupDir" -Source "$StageDir" -Receipt "$TransactionRecord" $DiagnosticArguments'
  Pop $0
  Pop $1
  ${If} $0 != 0
    DetailPrint "$1"
    SetErrorLevel 2
    !insertmacro AbortTransaction "$(CageSetupDetail2)"
  ${EndIf}
  ; The installation folder was kept, so the previous entries move back into it.
  nsExec::ExecToStack '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "$PLUGINSDIR\installation-files.ps1" -Operation attach -Target "$INSTDIR" -Source "$BackupDir" $DiagnosticArguments'
  Pop $0
  Pop $1
  ${If} $0 != 0
    DetailPrint "$1"
    SetErrorLevel 2
    !insertmacro AbortTransaction "$(CageSetupDetail3)"
  ${EndIf}
  nsExec::ExecToStack '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "$PLUGINSDIR\installation-files.ps1" -Operation complete -Target "$INSTDIR" -Receipt "$TransactionRecord" $DiagnosticArguments'
  Pop $0
  Pop $1
  ${If} $0 != 0
    SetErrorLevel 2
    !insertmacro AbortTransaction "$(CageSetupDetail4)"
  ${EndIf}
FunctionEnd

Function RunCloseWithConsent
  probe:
    nsExec::ExecToStack '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$CloseHelperDir\close-installation.ps1" -Target "$INSTDIR" -Backend "$CloseBackend" $CloseProof $2'
    Pop $0
    Pop $1
    DetailPrint "$1"
    ${If} $0 == 109
    ${AndIf} $CloseInteractive == 1
    ${AndIf} $2 != "-StopEnvironment"
      ; The elevated close-only process has no wizard, but this decision must
      ; still be interactive there. Do not supply a silent default.
      MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2|MB_SETFOREGROUND "$(CageConfirmStop)" IDYES confirmed
      StrCpy $0 1223
      Return
      confirmed:
        StrCpy $2 "-StopEnvironment"
        Goto probe
    ${EndIf}
FunctionEnd

Function CloseBroker
  ${If} $ClosePipe != ""
    System::Call 'kernel32::CloseHandle(p $ClosePipe)'
    StrCpy $ClosePipe ""
  ${EndIf}
FunctionEnd

Function LaunchCloseBroker
  InitPluginsDir
  SetOutPath "$PLUGINSDIR\launch"
  File /oname=close-installation.ps1 "close-installation.ps1"
  File /oname=installer-process.cs "installer-process.cs"
  nsExec::ExecToStack '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$OUTDIR\close-installation.ps1" -RequestElevation -WizardProcessId $3 -Installer "$EXEPATH"'
  Pop $0
  Pop $1
  SetOutPath "$TEMP"
FunctionEnd

Function StartCloseBroker
  System::Call 'shell32::IsUserAnAdmin() i.r0'
  ${If} $0 != 0
    StrCpy $0 0
    Return
  ${EndIf}
  System::Call 'kernel32::GetCurrentProcessId() i.r3'
  ; Local message pipe, first instance only. Poll only until the specific
  ; elevated installer connects, then use blocking messages on that connection.
  System::Call 'kernel32::CreateNamedPipeW(w "\\.\pipe\Cage.Setup.$3", i 0x80003, i 15, i 1, i 4096, i 4096, i 0, p 0) p.r0'
  ${If} $0 == -1
    StrCpy $0 111
    Return
  ${EndIf}
  StrCpy $ClosePipe $0
  Call LaunchCloseBroker
  ${If} $0 != 0
    Return
  ${EndIf}
  StrCpy $BrokerPid $1
  System::Call 'kernel32::OpenProcess(i 0x101000, i 0, i $BrokerPid) p.r4'
  ${If} $4 == 0
    StrCpy $0 111
    Return
  ${EndIf}
  StrCpy $5 0
  connect:
    System::Call 'kernel32::ConnectNamedPipe(p $ClosePipe, p 0) i.r0'
    System::Call 'kernel32::GetNamedPipeClientProcessId(p $ClosePipe, *i .r1) i.r0'
    ${If} $0 != 0
      ${If} $1 == $BrokerPid
        System::Call 'kernel32::SetNamedPipeHandleState(p $ClosePipe, *i 2, p 0, p 0) i.r0'
        ${If} $0 != 0
          System::Call 'kernel32::CloseHandle(p r4)'
          StrCpy $0 0
          Return
        ${EndIf}
      ${EndIf}
      System::Call 'kernel32::DisconnectNamedPipe(p $ClosePipe)'
    ${EndIf}
    System::Call 'kernel32::WaitForSingleObject(p r4, i 50) i.r0'
    IntOp $5 $5 + 1
    ${If} $0 == 258
    ${AndIf} $5 < 1200
      Goto connect
    ${EndIf}
  System::Call 'kernel32::GetExitCodeProcess(p r4, *i .r1) i.r0'
  System::Call 'kernel32::CloseHandle(p r4)'
  StrCpy $0 111
  ${If} $1 == 116
    StrCpy $0 116
  ${EndIf}
FunctionEnd

Function RequestBrokerClose
  ; The only request is an installation directory. The privileged side owns
  ; the stop confirmation, backend and script; replies are fixed-size codes.
  StrLen $2 $INSTDIR
  IntOp $2 $2 + 1
  IntOp $2 $2 * 2
  System::Call 'kernel32::WriteFile(p $ClosePipe, w "$INSTDIR", i r2, *i .r3, p 0) i.r0'
  ${If} $0 != 0
  ${AndIf} $3 == $2
    System::Call 'kernel32::ReadFile(p $ClosePipe, *i .r1, i 4, *i .r2, p 0) i.r0'
    ${If} $0 != 0
    ${AndIf} $2 == 4
      StrCpy $0 $1
      Return
    ${EndIf}
  ${EndIf}
  StrCpy $0 111
FunctionEnd

Function RunElevatedClose
  ; Extract trusted code afresh into this instance's restricted plugin
  ; directory. No executable or script is loaded from the parent's stage.
  InitPluginsDir
  ; Windows PowerShell's C# compiler resolves System.dll from its working
  ; directory. NSIS puts an unrelated native System.dll in the plugin root.
  StrCpy $CloseHelperDir "$PLUGINSDIR\shutdown"
  ClearErrors
  SetOutPath "$CloseHelperDir"
  File /oname=close-installation.ps1 "close-installation.ps1"
  File /oname=installer-process.cs "installer-process.cs"
!ifdef NSIS_WIN32_MAKENSIS
  File /oname=cage.exe "${APP_DIR}\resources\cage.exe"
!if /FileExists "${APP_DIR}\resources\client-only"
  File /oname=client-only "${APP_DIR}\resources\client-only"
!endif
!else
  File /oname=cage.exe "${APP_DIR}/resources/cage.exe"
!if /FileExists "${APP_DIR}/resources/client-only"
  File /oname=client-only "${APP_DIR}/resources/client-only"
!endif
!endif
  ${If} ${Errors}
    StrCpy $0 116
    Return
  ${EndIf}
  System::Call 'kernel32::SetEnvironmentVariableW(w "TMP", w "$CloseHelperDir")'
  System::Call 'kernel32::SetEnvironmentVariableW(w "TEMP", w "$CloseHelperDir")'
  System::Call 'kernel32::SetEnvironmentVariableW(w "PSModulePath", w "$SYSDIR\WindowsPowerShell\v1.0\Modules")'
  StrCpy $CloseBackend "$CloseHelperDir\cage.exe"
  StrCpy $CloseProof '-WizardProcessId $CloseWizardPid -Installer "$EXEPATH"'
  StrCpy $CloseInteractive 1
  nsExec::ExecToStack '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$CloseHelperDir\close-installation.ps1" -CheckWizard $CloseProof'
  Pop $0
  Pop $1
  ${If} $0 != 0
    ${If} $0 != 116
      StrCpy $0 111
    ${EndIf}
    Return
  ${EndIf}
  ; Anonymous security QoS prevents the lower-privilege server from
  ; impersonating this client. Neither side ever reconnects to another peer.
  System::Call 'kernel32::WaitNamedPipeW(w "\\.\pipe\Cage.Setup.$CloseWizardPid", i 60000) i.r0'
  System::Call 'kernel32::CreateFileW(w "\\.\pipe\Cage.Setup.$CloseWizardPid", i 0xc0000000, i 0, p 0, i 3, i 0x100000, p 0) p.r0'
  ${If} $0 == -1
    StrCpy $0 111
    Return
  ${EndIf}
  StrCpy $ClosePipe $0
  System::Call 'kernel32::GetNamedPipeServerProcessId(p $ClosePipe, *i .r1) i.r0'
  ${If} $0 == 0
  ${OrIf} $1 != $CloseWizardPid
    Call CloseBroker
    StrCpy $0 111
    Return
  ${EndIf}
  IntOp $R8 ${NSIS_MAX_STRLEN} * 2
  StrCpy $R7 ""
  receive:
    System::Call 'kernel32::ReadFile(p $ClosePipe, w .r1, i R8, *i .r2, p 0) i.r0'
    ${If} $0 == 0
      Goto finished
    ${EndIf}
    StrLen $3 $1
    IntOp $3 $3 + 1
    IntOp $3 $3 * 2
    ${If} $3 != $2
    ${OrIf} $1 == ""
      Goto finished
    ${EndIf}
    ; Retrying a failed close may only target the original directory.
    ${If} $R7 == ""
      StrCpy $R7 $1
    ${EndIf}
    StrCpy $INSTDIR $1
    StrCpy $0 111
    ${If} $INSTDIR == $R7
    ${AndIf} ${FileExists} "$INSTDIR\Cage.install-id"
      StrCpy $2 "-CloseIdleClient"
      Call RunCloseWithConsent
    ${EndIf}
    ; nsExec launch errors are words; never serialize them as success.
    ${If} $0 == "error"
    ${OrIf} $0 == "timeout"
      StrCpy $0 110
    ${EndIf}
    System::Call 'kernel32::WriteFile(p $ClosePipe, *i r0, i 4, *i .r1, p 0) i.r2'
    ${If} $2 != 0
    ${AndIf} $1 == 4
      Goto receive
    ${EndIf}
  finished:
  Call CloseBroker
  SetOutPath "$SYSDIR"
  StrCpy $0 0
FunctionEnd

Function PrepareReplacement
  !insertmacro InstallPhase "closing_target_application"
  DetailPrint "正在准备关闭本地环境和 Cage…"
  retry_close:
    StrCpy $CloseHelperDir "$PLUGINSDIR"
    StrCpy $CloseBackend "$StageDir\resources\cage.exe"
    StrCpy $CloseProof ""
    StrCpy $CloseInteractive 0
    StrCpy $2 ""
    ${If} $UpdateMode == "1"
      StrCpy $2 "-StopEnvironment"
    ${ElseIfNot} ${Silent}
      StrCpy $2 "-CloseIdleClient"
      StrCpy $CloseInteractive 1
    ${EndIf}
    ${If} $ClosePipe != ""
      Call RequestBrokerClose
    ${Else}
      Call RunCloseWithConsent
    ${EndIf}
    StrCpy $HelperExit $0
    ${If} $0 == 1223
      SetErrorLevel 1223
      RMDir /r "$StageDir"
      !insertmacro AbortTransaction "已取消升级，原安装已保留。"
    ${EndIf}
    ${If} $0 == 0
      Return
    ${EndIf}
    ${If} $0 == 109
      DetailPrint "本地环境仍在运行。请打开安装向导，或在静默升级时使用 /UPDATE。"
    ${ElseIf} $0 == 111
      MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "检测到其他配置或安装的 Cage 后台进程。请确认对应环境已退出后重试。" /SD IDCANCEL IDRETRY retry_close
    ${ElseIf} $0 == 112
      MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "此安装仍有虚拟机在运行。请保存文件并停止 Cage 环境，然后重试。" /SD IDCANCEL IDRETRY retry_close
    ${ElseIf} $0 == 113
      MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "无法确认代理进程归属。请关闭占用此安装 resources\mihomo.exe 的代理，然后重试。" /SD IDCANCEL IDRETRY retry_close
    ${ElseIf} $0 == 115
      DetailPrint "正在运行的 Cage 需要管理员权限。请使用交互式安装向导，或在同一账户的管理员会话中静默升级。"
    ${ElseIf} $0 == 114
      MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "Windows 拒绝了关闭请求。请使用运行 Cage 的同一账户和权限重新打开安装程序。" /SD IDCANCEL IDRETRY retry_close
    ${ElseIf} $0 == 116
      MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "安装程序无法加载进程检测组件（116）。请重新打开安装包。" /SD IDCANCEL IDRETRY retry_close
    ${ElseIf} $0 == 117
      MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "尚未确认环境已正常停止，安装已暂停。请在 Cage 的操作详情中查看停止结果，再重试。" /SD IDCANCEL IDRETRY retry_close
    ${Else}
      MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "Cage 尚未完成关闭。请重试；如仍失败，请查看安装详情（$0）。" /SD IDCANCEL IDRETRY retry_close
    ${EndIf}
    Call WriteInstallDiagnostic
    SetErrorLevel 2
    RMDir /r "$StageDir"
    !insertmacro AbortTransaction "Cage 未关闭，原安装已保留。"
FunctionEnd

Section "Cage" Main
  !insertmacro InstallPhase "acquiring_installation_lock"
  !insertmacro AcquireInstallationMutex
  StrCpy $TransactionRecord "$INSTDIR.cage-installation.json"
  !insertmacro InstallPhase "checking_destination"
  Call CheckDestination
  InitPluginsDir
  SetOutPath "$PLUGINSDIR"
  File /oname=close-installation.ps1 "close-installation.ps1"
  File /oname=installer-process.cs "installer-process.cs"
  File /oname=installation-files.ps1 "installation-files.ps1"
  File /oname=verified-file-deletion.cs "verified-file-deletion.cs"
  SetOutPath "$TEMP"
  ${If} ${FileExists} "$TransactionRecord"
    !insertmacro InstallPhase "checking_previous_transaction"
    Call DiscardEmptyFreshReceipt
    ${If} $0 != 0
      SetErrorLevel 2
      !insertmacro AbortTransaction "存在未处理的安装事务记录：$TransactionRecord。请先按记录恢复保留的目录，再重试。"
    ${EndIf}
  ${EndIf}
  ${If} $ExistingInstall == "1"
    !insertmacro InstallPhase "checking_bound_vm_location"
    nsExec::ExecToStack '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "$PLUGINSDIR\installation-files.ps1" -Operation check-vm-location -Target "$INSTDIR" $DiagnosticArguments'
    Pop $0
    Pop $1
    ${If} $0 != 0
      StrCpy $HelperExit $0
      Call WriteInstallDiagnostic
      DetailPrint "$1"
      SetErrorLevel 2
      ${If} $0 == 108
        MessageBox MB_OK|MB_ICONEXCLAMATION "此程序目录中有已绑定的 Windows 虚拟机。请重新运行安装包，选择另一个空目录安装 Cage。保留原目录和虚拟磁盘，勿运行旧卸载程序。" /SD IDOK
      ${Else}
        MessageBox MB_OK|MB_ICONEXCLAMATION "无法确认现有 Windows 虚拟机的位置。请将新版 Cage 安装到另一个空目录，并保留原目录。" /SD IDOK
      ${EndIf}
      !insertmacro AbortTransaction "请保留原目录，并将新程序安装到另一个空目录。"
    ${EndIf}
  ${EndIf}
  ${GetParent} "$INSTDIR" $0
  CreateDirectory "$0"
  GetTempFileName $StageDir "$0"
  Delete "$StageDir"
  CreateDirectory "$StageDir"
  !insertmacro InstallPhase "unpacking_application"
  SetOutPath "$StageDir"
  ClearErrors
!ifdef NSIS_WIN32_MAKENSIS
  File /r "${APP_DIR}\*"
!else
  File /r "${APP_DIR}/*"
!endif
  WriteUninstaller "$StageDir\Uninstall.exe"
  ${If} ${Errors}
    SetOutPath "$TEMP"
    RMDir /r "$StageDir"
    SetErrorLevel 2
    !insertmacro AbortTransaction "$(CageSetupUnpack)"
  ${EndIf}

  ; Install the bundled offline runtime only when WebView2 is absent.
  !insertmacro InstallPhase "detecting_webview_runtime"
  SetRegView 32
  ReadRegStr $0 HKLM "SOFTWARE\Microsoft\EdgeUpdate\Clients\${WEBVIEW2_APP_ID}" "pv"
  ReadRegStr $1 HKCU "Software\Microsoft\EdgeUpdate\Clients\${WEBVIEW2_APP_ID}" "pv"
  SetRegView 64
  ${If} $0 == ""
  ${OrIf} $0 == "0.0.0.0"
    ${If} $1 == ""
    ${OrIf} $1 == "0.0.0.0"
      DetailPrint "$(CageSetupWebView)"
      !insertmacro InstallPhase "installing_webview_runtime"
      ExecWait '"$StageDir\resources\runtime\MicrosoftEdgeWebView2RuntimeInstallerX64.exe" /silent /install' $0
      StrCpy $HelperExit $0
      Call WriteInstallDiagnostic
      ${If} $0 != 0
        SetOutPath "$TEMP"
        RMDir /r "$StageDir"
        SetErrorLevel 2
        !insertmacro AbortTransaction "$(CageSetupWebViewError)"
      ${EndIf}
    ${EndIf}
  ${EndIf}

  SetOutPath "$TEMP"
  StrCpy $BackupDir ""
  ${If} $ExistingInstall == "1"
    retry_replacement:
    Call PrepareReplacement
    !insertmacro InstallPhase "checking_stopped_processes"
    !insertmacro CheckStopped "Cage.exe" desktop 1
    !insertmacro CheckStopped "resources\cage.exe" backend 1
    !insertmacro CheckStopped "resources\mihomo.exe" proxy 1
    !insertmacro CheckStopped "resources\runtime\qemu\qemu-system-x86_64.exe" vm 1
    ${GetParent} "$INSTDIR" $0
    GetTempFileName $BackupDir "$0"
    Delete "$BackupDir"
  ${EndIf}
  DetailPrint "$(CageSetupDetail6)"
  !insertmacro InstallPhase "preparing_file_transaction"
  ; CageData is the default storage of a packaged Windows installation. It
  ; stays in place: a VM registered on it keeps its paths and open handles.
  nsExec::ExecToStack '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "$PLUGINSDIR\installation-files.ps1" -Operation prepare -Target "$StageDir" -Source "$INSTDIR" -Backup "$BackupDir" -Receipt "$TransactionRecord" -KeepInPlace CageData $DiagnosticArguments'
  Pop $0
  Pop $1
  StrCpy $HelperExit $0
  Call WriteInstallDiagnostic
  DetailPrint "$1"
  ${If} $0 != 0
    RMDir /r "$StageDir"
    SetErrorLevel 2
    !insertmacro AbortTransaction "$(CageSetupDetail7)"
  ${EndIf}
  ${If} $ExistingInstall == "1"
    ; Cage can be opened again while the payload unpacks. Windows lets detach
    ; rename a running image, so the old App and controller would keep running
    ; from the backup folder and the new App would attach to that controller.
    !insertmacro InstallPhase "rechecking_running_application"
    !insertmacro ProbeApplicationStopped
    ${If} $BusyImage != ""
      StrCpy $HelperExit "application_file_in_use"
      Call WriteInstallDiagnostic
      nsExec::ExecToStack '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "$PLUGINSDIR\installation-files.ps1" -Operation complete -Target "$INSTDIR" -Receipt "$TransactionRecord" $DiagnosticArguments'
      Pop $0
      Pop $1
      RMDir /r "$StageDir"
      SetErrorLevel 2
      !insertmacro AbortTransaction "$(CageSetupStop)"
    ${EndIf}
    !insertmacro InstallPhase "moving_previous_application"
    ; The installation folder itself stays; only its program and personal
    ; entries move, so kept data and open handles below it are untouched.
    nsExec::ExecToStack '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "$PLUGINSDIR\installation-files.ps1" -Operation detach -Target "$BackupDir" -Source "$INSTDIR" -Receipt "$TransactionRecord" $DiagnosticArguments'
    Pop $0
    Pop $1
    StrCpy $HelperExit $0
    Call WriteInstallDiagnostic
    ${If} $0 != 0
      DetailPrint "$1"
      ${If} $0 == 3
        SetErrorLevel 2
        !insertmacro AbortTransaction "部分旧文件未能移回。请保留 $BackupDir、$StageDir 和 $TransactionRecord 以便恢复。"
      ${EndIf}
      nsExec::ExecToStack '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "$PLUGINSDIR\installation-files.ps1" -Operation complete -Target "$INSTDIR" -Receipt "$TransactionRecord" $DiagnosticArguments'
      Pop $0
      Pop $1
      RMDir /r "$StageDir"
      SetErrorLevel 2
      !insertmacro AbortTransaction "$(CageSetupBusyFiles)"
    ${EndIf}
    DetailPrint "$(CageSetupDetail8)"
    !insertmacro InstallPhase "moving_personal_files"
    nsExec::ExecToStack '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "$PLUGINSDIR\installation-files.ps1" -Operation move -Target "$StageDir" -Source "$BackupDir" -Receipt "$TransactionRecord" $DiagnosticArguments'
    Pop $0
    Pop $1
    StrCpy $HelperExit $0
    Call WriteInstallDiagnostic
    DetailPrint "$1"
    ${If} $0 != 0
      Call RestorePreservedFiles
      RMDir /r "$StageDir"
      SetErrorLevel 2
      !insertmacro AbortTransaction "$(CageSetupDetail9)"
    ${EndIf}
  ${Else}
    RMDir "$INSTDIR"
  ${EndIf}
  !insertmacro InstallPhase "publishing_application"
  ClearErrors
  ${If} $BackupDir != ""
  ${OrIf} ${FileExists} "$INSTDIR\*.*"
    ; The kept installation folder receives the staged entries one by one.
    ; A pre-created empty folder whose handle is held by another process
    ; stays in place after RMDir and is populated the same way.
    StrCpy $0 "attach"
    ${If} $BackupDir == ""
      StrCpy $0 "attach-fresh"
    ${EndIf}
    nsExec::ExecToStack '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "$PLUGINSDIR\installation-files.ps1" -Operation $0 -Target "$INSTDIR" -Source "$StageDir" $DiagnosticArguments'
    Pop $0
    Pop $1
    StrCpy $HelperExit $0
    Call WriteInstallDiagnostic
    ${If} $0 == 3
      SetErrorLevel 2
      !insertmacro AbortTransaction "部分新文件未能移回。请保留 $BackupDir、$StageDir 和 $TransactionRecord 以便恢复。"
    ${ElseIf} $0 != 0
      DetailPrint "$1"
      SetErrors
    ${EndIf}
  ${Else}
    ; On the same volume publish atomically without replacing an entry that
    ; appeared during preparation. A temporary scanner lock gets a short retry.
    StrCpy $2 0
    publish_fresh:
    System::Call 'kernel32::MoveFileExW(w "$StageDir", w "$INSTDIR", i 0) i .r0 ?e'
    Pop $1
    ${If} $0 == 0
      ${If} $1 == 5
      ${OrIf} $1 == 32
      ${OrIf} $1 == 33
        IntOp $2 $2 + 1
        ${If} $2 < 20
          Sleep 500
          Goto publish_fresh
        ${EndIf}
      ${EndIf}
      StrCpy $PublishError $1
      SetErrors
    ${EndIf}
  ${EndIf}
  ${If} ${Errors}
    ${If} $BackupDir != ""
      Call RestorePreservedFiles
    ${Else}
      RMDir /r "$StageDir"
      Call DiscardEmptyFreshReceipt
      SetErrorLevel 2
      ${If} $0 != 0
        !insertmacro AbortTransaction "发布程序失败（Windows 错误 $PublishError）。请保留 $TransactionRecord 核对安装状态。"
      ${EndIf}
      !insertmacro AbortTransaction "发布程序失败（Windows 错误 $PublishError）。请检查目录占用或权限后重试。"
    ${EndIf}
    RMDir /r "$StageDir"
    ${If} $BackupDir == ""
      ; A first installation has nothing to restore: remove its receipt so a
      ; retry is not refused. The helper keeps it if any entry was involved.
      nsExec::ExecToStack '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "$PLUGINSDIR\installation-files.ps1" -Operation abandon -Target "$INSTDIR" -Receipt "$TransactionRecord" $DiagnosticArguments'
      Pop $0
      Pop $1
    ${EndIf}
    SetErrorLevel 2
    !insertmacro AbortTransaction "$(CageSetupRestore)"
  ${EndIf}
  ${If} $BackupDir != ""
    !insertmacro InstallPhase "cleaning_previous_application"
    DetailPrint "$(CageSetupDetail10)"
    nsExec::ExecToStack '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "$PLUGINSDIR\installation-files.ps1" -Operation cleanup -Target "$INSTDIR" -Source "$BackupDir" -Receipt "$TransactionRecord" $DiagnosticArguments'
    Pop $0
    Pop $1
    StrCpy $HelperExit $0
    Call WriteInstallDiagnostic
    DetailPrint "$1"
    ${If} $0 != 0
      DetailPrint "$(CageSetupDetail11)"
      SetErrorLevel 2
      !insertmacro AbortTransaction "$(CageSetupDetail12)"
    ${EndIf}
  ${Else}
    !insertmacro InstallPhase "completing_file_transaction"
    nsExec::ExecToStack '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "$PLUGINSDIR\installation-files.ps1" -Operation complete -Target "$INSTDIR" -Receipt "$TransactionRecord" $DiagnosticArguments'
    Pop $0
    Pop $1
    StrCpy $HelperExit $0
    Call WriteInstallDiagnostic
    ${If} $0 != 0
      SetErrorLevel 2
      !insertmacro AbortTransaction "$(CageSetupDetail13)"
    ${EndIf}
  ${EndIf}
  !insertmacro InstallPhase "registering_installation"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayName" "Cage"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "Publisher" "Cage contributors"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "UninstallString" '$\"$INSTDIR\Uninstall.exe$\"'
  WriteRegStr HKCU "${UNINSTALL_KEY}" "QuietUninstallString" '$\"$INSTDIR\Uninstall.exe$\" /S'
  WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayIcon" "$INSTDIR\Cage.exe,0"
  WriteRegDWORD HKCU "${UNINSTALL_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTALL_KEY}" "NoRepair" 1
  SetOutPath "$INSTDIR"
  ${If} $DesktopShortcut == 1
    CreateShortcut "$DESKTOP\Cage.lnk" "$INSTDIR\Cage.exe"
  ${Else}
    Delete "$DESKTOP\Cage.lnk"
  ${EndIf}
  ${If} $StartMenuShortcuts == 1
    CreateDirectory "$SMPROGRAMS\Cage"
    CreateShortcut "$SMPROGRAMS\Cage\Cage.lnk" "$INSTDIR\Cage.exe"
    CreateShortcut "$SMPROGRAMS\Cage\Uninstall Cage.lnk" "$INSTDIR\Uninstall.exe"
  ${Else}
    Delete "$SMPROGRAMS\Cage\Cage.lnk"
    Delete "$SMPROGRAMS\Cage\Uninstall Cage.lnk"
    RMDir "$SMPROGRAMS\Cage"
  ${EndIf}
  WriteRegDWORD HKCU "${UNINSTALL_KEY}" "DesktopShortcut" $DesktopShortcut
  WriteRegDWORD HKCU "${UNINSTALL_KEY}" "StartMenuShortcuts" $StartMenuShortcuts
  File /oname=$PLUGINSDIR\terminal-path.ps1 "..\..\cmd\cage\terminal-path.ps1"
  nsExec::ExecToLog /TIMEOUT=20000 '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\terminal-path.ps1" -InstallLocation "$INSTDIR" -Action Register'
  Pop $0
  SendMessage ${HWND_BROADCAST} ${WM_SETTINGCHANGE} 0 "STR:Environment" /TIMEOUT=3000
  ${If} $LANGUAGE != $InstallerSystemLanguage
    ; Seed a fresh profile after a successful interactive installation.
    nsExec::ExecToLog /TIMEOUT=10000 '"$INSTDIR\resources\cage.exe" interface-language --seed-windows-id "$LANGUAGE"'
    Pop $0
  ${EndIf}
  !insertmacro InstallPhase "completed"
  !insertmacro ReleaseInstallationMutex
  SetErrorLevel 0
SectionEnd

Function DiscardEmptyFreshReceipt
  nsExec::ExecToStack '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "$PLUGINSDIR\installation-files.ps1" -Operation discard-empty-fresh -Target "$INSTDIR" -Receipt "$TransactionRecord" $DiagnosticArguments'
  Pop $0
  Pop $1
  ${If} $0 != 0
    DetailPrint "$1"
  ${EndIf}
FunctionEnd

Function un.onInit
  !insertmacro CageSelectInstallerLanguage
  StrCpy $InstallOutcome "running"
  StrCpy $HelperExit ""
  StrCpy $DiagnosticArguments ""
  ${GetParameters} $0
  ${GetOptions} $0 "/DIAGNOSTICS=" $DiagnosticFile
  ${If} $DiagnosticFile != ""
    StrCpy $DiagnosticArguments '-Diagnostics "$DiagnosticFile.helper.json"'
  ${EndIf}
  !insertmacro UninstallPhase "checking_installation_identity"
  SetShellVarContext current
  SetRegView 64
  FileOpen $0 "$INSTDIR\Cage.install-id" r
  FileRead $0 $1
  FileClose $0
  ${If} $1 != "${APP_ID}"
    StrCpy $HelperExit "identity_mismatch"
    Call un.WriteInstallDiagnostic
    SetErrorLevel 2
    !insertmacro AbortTransaction "$(CageSetupIdentity)"
  ${EndIf}
  !insertmacro UninstallPhase "checking_stopped_processes"
  !insertmacro CheckStopped "Cage.exe" desktop 0
  !insertmacro CheckStopped "resources\cage.exe" backend 0
  !insertmacro CheckStopped "resources\mihomo.exe" proxy 0
  !insertmacro CheckStopped "resources\runtime\qemu\qemu-system-x86_64.exe" vm 0
FunctionEnd

Section "Uninstall"
  !insertmacro UninstallPhase "acquiring_installation_lock"
  !insertmacro AcquireInstallationMutex
  !insertmacro UninstallPhase "checking_pending_transaction"
  ${If} ${FileExists} "$INSTDIR.cage-installation.json"
    StrCpy $HelperExit "pending_install_transaction"
    Call un.WriteInstallDiagnostic
    SetErrorLevel 2
    !insertmacro AbortTransaction "$(CageSetupDetail14)"
  ${EndIf}
  InitPluginsDir
  SetOutPath "$PLUGINSDIR"
  File /oname=installation-files.ps1 "installation-files.ps1"
  File /oname=verified-file-deletion.cs "verified-file-deletion.cs"
  File /oname=install-files.json "${FILE_MANIFEST}"
  ; PowerShell 5.1 Add-Type must not resolve NSIS's native System.dll as a
  ; managed compiler reference from the plugin working directory.
  SetOutPath "$TEMP"
  !insertmacro UninstallPhase "removing_owned_files"
  nsExec::ExecToStack '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "$PLUGINSDIR\installation-files.ps1" -Operation uninstall -Target "$INSTDIR" -Manifest "$PLUGINSDIR\install-files.json" $DiagnosticArguments'
  Pop $0
  Pop $1
  StrCpy $HelperExit $0
  Call un.WriteInstallDiagnostic
  DetailPrint "$1"
  ${If} $0 != 0
    SetErrorLevel 2
    !insertmacro AbortTransaction "$(CageSetupDetail15)"
  ${EndIf}
  !insertmacro UninstallPhase "removing_shortcuts_and_registration"
  File /oname=$PLUGINSDIR\terminal-path.ps1 "..\..\cmd\cage\terminal-path.ps1"
  nsExec::ExecToLog /TIMEOUT=20000 '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\terminal-path.ps1" -InstallLocation "$INSTDIR" -Action Unregister'
  Pop $0
  SendMessage ${HWND_BROADCAST} ${WM_SETTINGCHANGE} 0 "STR:Environment" /TIMEOUT=3000
  ReadRegStr $0 HKCU "${UNINSTALL_KEY}" "InstallLocation"
  ${If} $0 == $INSTDIR
    Delete "$DESKTOP\Cage.lnk"
    Delete "$SMPROGRAMS\Cage\Cage.lnk"
    Delete "$SMPROGRAMS\Cage\Uninstall Cage.lnk"
    RMDir "$SMPROGRAMS\Cage"
    DeleteRegKey HKCU "${UNINSTALL_KEY}"
  ${EndIf}
  !insertmacro UninstallPhase "removing_install_directory"
  RMDir "$INSTDIR"
SectionEnd
