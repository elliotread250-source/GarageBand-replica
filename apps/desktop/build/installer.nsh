; Install folder. One-click per-user installers name the folder after the npm
; package ("@gbrdesktop"); use the product name instead, so the app lives in
; "%LOCALAPPDATA%\Programs\GarageBand Replica". The installer reads InstallLocation
; when it picks $INSTDIR, so a fresh install is pointed there; an existing install
; keeps its own folder.
!macro preInit
  !ifndef BUILD_UNINSTALLER
    ReadRegStr $0 HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
    ${if} $0 == ""
      WriteRegExpandStr HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation "$LOCALAPPDATA\Programs\${PRODUCT_NAME}"
    ${endif}
  !endif
!macroend

; Extra uninstaller behaviour. Projects are never touched: they live wherever
; the user saved them. Settings and the downloaded sound library are removed
; only if the user says so, and never during an update or a silent uninstall.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    ${ifNot} ${Silent}
      MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Also remove ${PRODUCT_NAME} settings and the downloaded sound library?$\r$\n$\r$\nYour projects are never removed." IDNO gbrKeepUserData
        RMDir /r "$APPDATA\${PRODUCT_NAME}"
        RMDir /r "$LOCALAPPDATA\${PRODUCT_NAME}"
      gbrKeepUserData:
    ${endIf}
  ${endIf}
!macroend
