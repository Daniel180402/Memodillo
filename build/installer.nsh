; Leaves the language picked in the installer where the app looks for it at its
; first start. 1040 is Italian.
!macro customInstall
  StrCpy $R8 "en"
  StrCmp $LANGUAGE 1040 0 +2
  StrCpy $R8 "it"
  FileOpen $R9 "$INSTDIR\resources\language" w
  FileWrite $R9 "$R8"
  FileClose $R9
!macroend
