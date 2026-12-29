; Đóng sạch mọi tiến trình chạy từ thư mục cài ($INSTDIR), gồm cả phần nền (supervisor, worker, plugin).
; Diệt tiến trình gốc (supervisor, cửa sổ chính) trước để supervisor không bật lại worker trong lúc cài đè,
; và lọc chặt theo tiền tố $INSTDIR\ để không đụng bản Deskby chạy thử ở thư mục khác hay Paseo bên ngoài.
!macro customCheckAppRunning
  ${if} "$INSTDIR" == ""
    Goto deskby_done
  ${endIf}

  System::Call 'kernel32::SetEnvironmentVariable(t "DESKBY_INSTDIR", t "$INSTDIR")'

  ${if} ${isUpdated}
    ; Chờ ngắn để cửa sổ Deskby vừa gọi app.quit() kịp thoát gọn trước khi quét lại.
    Sleep 1500
    Goto deskby_stop
  ${endIf}

  nsExec::Exec `"$PowerShellPath" -NoProfile -NonInteractive -Command "$$p=$$env:DESKBY_INSTDIR.TrimEnd('\')+'\';try{$$a=@(Get-CimInstance Win32_Process -EA Stop);$$m=@{};$$a|%{$$m[[int]$$_.ProcessId]=$$_};$$s=@{};for($$c=$$PID;$$c -and !$$s[$$c]){$$s[$$c]=1;$$c=if($$m[$$c]){[int]$$m[$$c].ParentProcessId}else{0}};$$n=@($$a|?{!$$s[[int]$$_.ProcessId] -and $$_.ExecutablePath -and $$_.ExecutablePath.StartsWith($$p,'OrdinalIgnoreCase')}).Count}catch{$$n=@(Get-Process -EA 0|?{$$_.Id -ne $$PID -and $$_.ProcessName -notlike 'Uninstall*' -and $$_.Path -and $$_.Path.StartsWith($$p,'OrdinalIgnoreCase')}).Count};if($$n -gt 0){exit 0};exit 1"`
  Pop $R0
  ${if} $R0 != 0
    Goto deskby_done
  ${endIf}

  MessageBox MB_OKCANCEL|MB_ICONEXCLAMATION "$(appRunning)" /SD IDOK IDOK deskby_stop
  Quit

  deskby_stop:
  DetailPrint "$(appClosing)"
  nsExec::Exec `"$PowerShellPath" -NoProfile -NonInteractive -Command "$$p=$$env:DESKBY_INSTDIR.TrimEnd('\')+'\';for($$i=0;$$i -lt 35;$$i++){$$r=@();try{$$a=@(Get-CimInstance Win32_Process -EA Stop);$$m=@{};$$a|%{$$m[[int]$$_.ProcessId]=$$_};$$s=@{};for($$c=$$PID;$$c -and !$$s[$$c]){$$s[$$c]=1;$$c=if($$m[$$c]){[int]$$m[$$c].ParentProcessId}else{0}};$$r=@($$a|?{!$$s[[int]$$_.ProcessId] -and $$_.ExecutablePath -and $$_.ExecutablePath.StartsWith($$p,'OrdinalIgnoreCase')})}catch{$$r=@(Get-Process -EA 0|?{$$_.Id -ne $$PID -and $$_.ProcessName -notlike 'Uninstall*' -and $$_.Path -and $$_.Path.StartsWith($$p,'OrdinalIgnoreCase')}|%{[pscustomobject]@{ProcessId=$$_.Id;ParentProcessId=0}})};if(!$$r.Count){if($$i){Start-Sleep -Milliseconds 300};exit 0};$$h=@{};$$r|%{$$h[[int]$$_.ProcessId]=1};$$r|?{!$$h[[int]$$_.ParentProcessId]}|%{Stop-Process -Id $$_.ProcessId -Force -EA 0};$$r|%{Stop-Process -Id $$_.ProcessId -Force -EA 0};Start-Sleep -Milliseconds 300};exit 1"`
  Pop $R0
  ${if} $R0 != 0
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(appCannotBeClosed)" /SD IDCANCEL IDRETRY deskby_stop
    Quit
  ${endIf}

  deskby_done:
  !ifndef BUILD_UNINSTALLER
    ; Cài đè: dời bản cũ sang bên bằng một lần đổi tên, chỉ để lại hai file mà bước gỡ bản cũ cần. Gỡ từng file trong
    ; hơn mười nghìn file rất lâu. App xoá thư mục -cu ở lần mở sau. Không đổi tên được thì gỡ như thường.
    ${if} ${FileExists} "$INSTDIR\${UNINSTALL_FILENAME}"
      RMDir /r "$INSTDIR-cu"
      ; Trình cài đang đứng trong $INSTDIR, không ra ngoài thì Windows không cho đổi tên.
      SetOutPath $TEMP
      ClearErrors
      Rename "$INSTDIR" "$INSTDIR-cu"
      ${ifNot} ${Errors}
        CreateDirectory "$INSTDIR"
        Rename "$INSTDIR-cu\${UNINSTALL_FILENAME}" "$INSTDIR\${UNINSTALL_FILENAME}"
        Rename "$INSTDIR-cu\${APP_EXECUTABLE_FILENAME}" "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
      ${endIf}
      ClearErrors
    ${endIf}
  !endif
!macroend

; Bung phần nền từ gói, xem bung.cjs. Không được thì thôi: app bung lại ở lần mở đầu.
!macro customInstall
  System::Call 'kernel32::SetEnvironmentVariable(t "ELECTRON_RUN_AS_NODE", t "1")'
  nsExec::Exec '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "$INSTDIR\resources\app.asar\bung.cjs" "$INSTDIR\resources"'
  Pop $R0
  ; Biến này còn thì Deskby mở sau khi cài sẽ không có cửa sổ.
  System::Call 'kernel32::SetEnvironmentVariable(t "ELECTRON_RUN_AS_NODE", i 0)'
!macroend

; Gỡ Deskby thì bỏ luôn mục khởi động cùng Windows. Cập nhật cũng chạy bộ gỡ, lúc đó phải giữ lại.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    ; Các thư mục ban-moi.cjs và trao.cjs dựng cạnh thư mục cài.
    RMDir /r "$INSTDIR-moi"
    RMDir /r "$INSTDIR-cu"
    RMDir /r "$INSTDIR-trao"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "vn.trainc.deskby"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "vn.trainc.deskby"
  ${endIf}
!macroend
