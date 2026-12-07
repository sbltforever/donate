# Chạy trên máy tính (Windows): lấy donate mới từ Zypage, đẩy lịch sử lên nhánh "data"
# của repo, rồi nhờ GitHub dựng lại trang web.
# Lịch chạy tự động: tạo bằng collector/install-task.ps1 (khoảng 15 phút một lần).
# Cần: Node.js, git, GitHub CLI (gh) đã đăng nhập.

[Console]::OutputEncoding = [Text.Encoding]::UTF8   # để tiếng Việt từ node không bị lỗi font trong log
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$log = Join-Path $PSScriptRoot 'last-run.log'
$gh = 'C:\Program Files\GitHub CLI\gh.exe'
if (-not (Test-Path $gh)) { $gh = 'gh' }

& {
  "=== $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') ==="
  $repo = (git remote get-url origin) -replace '^.*github\.com[/:]', '' -replace '\.git$', ''

  # Thư mục store = bản sao nhánh data (lịch sử donate)
  if (-not (Test-Path (Join-Path $root 'store\.git'))) {
    git -c core.longpaths=true clone -q --branch data --single-branch "https://github.com/$repo.git" store
    git -C store config core.longpaths true
  }

  node collector/collect.js --store store --out site/data --max-minutes 12

  git -C store add -A
  git -C store diff --cached --quiet
  if ($LASTEXITCODE -ne 0) {
    git -C store commit -q --amend -m "Du lieu donate"   # ghi đè 1 commit để repo không phình
    git -C store push -q -f origin HEAD:data
    if ($LASTEXITCODE -eq 0) { & $gh workflow run update.yml -R $repo --ref main }
  }
  "=== xong ==="
} *>&1 | Out-File -FilePath $log -Encoding utf8
