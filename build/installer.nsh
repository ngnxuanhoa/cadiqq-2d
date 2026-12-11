; CADIQQ 2D - Dang ky voi Windows de mo file .dxf / .dwg
; (hien trong "Open with" va trong Settings > Default apps)

; Don lien ket cu theo tung nguoi dung (ban cai truoc) neu rong hoac la cua CADIQQ,
; vi HKCU che mat HKLM khi cai cho moi nguoi dung
!macro cadiqqCleanUser EXT
  ReadRegStr $0 HKCU "Software\Classes\${EXT}" ""
  StrCmp $0 "" 0 +2
    DeleteRegValue HKCU "Software\Classes\${EXT}" ""
  StrCmp $0 "DXF Drawing" 0 +2
    DeleteRegValue HKCU "Software\Classes\${EXT}" ""
  StrCmp $0 "DWG Drawing" 0 +2
    DeleteRegValue HKCU "Software\Classes\${EXT}" ""
!macroend

!macro customInstall
  !insertmacro cadiqqCleanUser ".dxf"
  !insertmacro cadiqqCleanUser ".dwg"
  WriteRegStr SHCTX "Software\Classes\.dxf\OpenWithProgids" "CADIQQ.DXF" ""
  WriteRegStr SHCTX "Software\Classes\.dwg\OpenWithProgids" "CADIQQ.DWG" ""
  WriteRegStr SHCTX "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}" "FriendlyAppName" "${PRODUCT_NAME}"
  WriteRegStr SHCTX "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes" ".dxf" ""
  WriteRegStr SHCTX "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes" ".dwg" ""
  WriteRegStr SHCTX "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\DefaultIcon" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr SHCTX "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'
  WriteRegStr SHCTX "Software\CADIQQ\CADIQQ 2D\Capabilities" "ApplicationName" "${PRODUCT_NAME}"
  WriteRegStr SHCTX "Software\CADIQQ\CADIQQ 2D\Capabilities" "ApplicationDescription" "2D CAD for mechanical, building and electrical drawings (DXF, DWG)"
  WriteRegStr SHCTX "Software\CADIQQ\CADIQQ 2D\Capabilities" "ApplicationIcon" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr SHCTX "Software\CADIQQ\CADIQQ 2D\Capabilities\FileAssociations" ".dxf" "CADIQQ.DXF"
  WriteRegStr SHCTX "Software\CADIQQ\CADIQQ 2D\Capabilities\FileAssociations" ".dwg" "CADIQQ.DWG"
  WriteRegStr SHCTX "Software\RegisteredApplications" "CADIQQ 2D" "Software\CADIQQ\CADIQQ 2D\Capabilities"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro customUnInstall
  DeleteRegValue SHCTX "Software\Classes\.dxf\OpenWithProgids" "CADIQQ.DXF"
  DeleteRegValue SHCTX "Software\Classes\.dwg\OpenWithProgids" "CADIQQ.DWG"
  DeleteRegKey SHCTX "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}"
  DeleteRegKey SHCTX "Software\CADIQQ\CADIQQ 2D"
  DeleteRegKey /ifempty SHCTX "Software\CADIQQ"
  DeleteRegValue SHCTX "Software\RegisteredApplications" "CADIQQ 2D"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
