# Tạo lịch chạy tự động trên Windows: chạy collector/run-local.ps1 khoảng 15 phút một lần
# khi máy đang bật và bạn đang đăng nhập.
#   Gỡ lịch:  Unregister-ScheduledTask -TaskName "Tong hop donate SBLT" -Confirm:$false
$script = Join-Path $PSScriptRoot 'run-local.ps1'
# conhost --headless: chạy PowerShell mà không mở cửa sổ nào (kể cả chớp lên rồi ẩn)
$action = New-ScheduledTaskAction -Execute 'conhost.exe' `
  -Argument "--headless powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$script`""
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) `
  -RepetitionInterval (New-TimeSpan -Minutes 15)
$settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -StartWhenAvailable `
  -ExecutionTimeLimit (New-TimeSpan -Minutes 20) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName 'Tong hop donate SBLT' -Action $action -Trigger $trigger -Settings $settings `
  -Description 'Lấy donate Zypage của team SBLT và cập nhật trang web' -Force | Out-Null
"Đã tạo lịch chạy 'Tong hop donate SBLT' (15 phút một lần)."
