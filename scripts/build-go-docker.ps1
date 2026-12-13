param(
  [string]$Image = "markvault:go",
  [string]$GoExecutable = "go",
  [ValidateSet("amd64", "arm64")][string]$Architecture = "amd64",
  [string]$CertificatesFile = "",
  [string]$CertificatesContainer = ""
)

$ErrorActionPreference = "Stop"
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$contextDir = Join-Path $repoRoot (".data/go-image-" + [guid]::NewGuid().ToString("N"))
$savedGoOS = $env:GOOS
$savedGoArch = $env:GOARCH
$savedCGO = $env:CGO_ENABLED
Push-Location $repoRoot
try {
  Write-Warning "离线 scratch 镜像不含 Deno，无法运行服务端脚本插件。需要此功能请使用根目录 Dockerfile 或官方镜像。"
  if ([bool]$CertificatesFile -eq [bool]$CertificatesContainer) {
    throw "请通过 CertificatesFile 或 CertificatesContainer 指定一个可信 CA 证书来源，不能同时指定"
  }
  if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { throw "找不到 Docker CLI" }
  if (-not (Get-Command $GoExecutable -ErrorAction SilentlyContinue)) {
    $GoExecutable = Join-Path $repoRoot ".data/tools/go/bin/go.exe"
    if (-not (Test-Path -LiteralPath $GoExecutable)) { throw "找不到 Go 工具链" }
  }
  New-Item -ItemType Directory -Force -Path $contextDir | Out-Null
  if ($CertificatesFile) {
    Copy-Item -LiteralPath $CertificatesFile -Destination (Join-Path $contextDir "ca-certificates.crt")
  } else {
    docker cp "${CertificatesContainer}:/etc/ssl/certs/ca-certificates.crt" (Join-Path $contextDir "ca-certificates.crt")
    if ($LASTEXITCODE -ne 0) { throw "从原容器复制 CA 证书失败" }
  }
  $certificates = Get-Item -LiteralPath (Join-Path $contextDir "ca-certificates.crt")
  if ($certificates.PSIsContainer -or $certificates.Length -eq 0) { throw "CA 证书文件为空或不是普通文件" }
  pnpm build
  if ($LASTEXITCODE -ne 0) { throw "前端构建失败" }
  $env:GOOS = "linux"
  $env:GOARCH = $Architecture
  $env:CGO_ENABLED = "0"
  foreach ($program in @("markvault", "markvault-migrate")) {
    & $GoExecutable build -trimpath '-ldflags=-s -w' -o (Join-Path $contextDir $program) "./cmd/$program"
    if ($LASTEXITCODE -ne 0) { throw "$program Linux 程序构建失败" }
  }
  Copy-Item -LiteralPath (Join-Path $repoRoot "dist") -Destination (Join-Path $contextDir "dist") -Recurse
  New-Item -ItemType Directory -Path (Join-Path $contextDir "empty") | Out-Null
  New-Item -ItemType File -Path (Join-Path $contextDir "empty/.keep") | Out-Null
  docker build --load --platform "linux/$Architecture" -f docker/Dockerfile.go-prebuilt -t $Image $contextDir
  if ($LASTEXITCODE -ne 0) { throw "Docker 镜像构建失败" }
  Write-Host "镜像构建完成，构建缓存位于 $contextDir"
} finally {
  $env:GOOS = $savedGoOS
  $env:GOARCH = $savedGoArch
  $env:CGO_ENABLED = $savedCGO
  Pop-Location
}
