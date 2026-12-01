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
