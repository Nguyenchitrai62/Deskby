; Gỡ Deskby thì bỏ luôn mục khởi động cùng Windows. Cập nhật cũng chạy bộ gỡ, lúc đó phải giữ lại.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "vn.trainc.office"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "vn.trainc.office"
  ${endIf}
!macroend
