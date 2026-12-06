<#
.SYNOPSIS
    FnTune 一键打包脚本（Windows / PowerShell 5.1+）

.DESCRIPTION
    自动完成：
      1. 定位 Rust 工具链（rustup / cargo）与 MSVC 生成工具（vcvarsall）
      2. 运行前端与 Rust 单元测试
      3. cargo tauri build（release + NSIS 安装包）
      4. 把产物复制到 ./dist

    工具链查找顺序（任一命中即用）：
      cargo      : CARGO_HOME -> PATH -> %USERPROFILE%\.cargo\bin -> D:\Environment\cargo\bin
      RUSTUP_HOME: %RUSTUP_HOME% -> D:\Environment\rustup -> %USERPROFILE%\.rustup
      MSVC       : vswhere 查询 -> 常见安装目录
      Windows SDK: 由 vcvarsall.bat 自动设置

    注意：本文件必须保存为 UTF-8 with BOM，否则 Windows PowerShell 5.1
    会按 GBK 解析中文注释，导致语法错误。

.PARAMETER Dev
    不打包，启动 cargo tauri dev（调试构建，比 release 快一个数量级）。
    src-tauri/ 改动会自动重编译重启；client/ 前端改动要重跑本脚本。
    dev.ps1 就是这个开关的快捷入口。

.PARAMETER SkipTest
    跳过测试（仅打包）

.PARAMETER SkipBundle
    只生成 exe，跳过 NSIS 打包

.PARAMETER Clean
    打包前 cargo clean

.PARAMETER OutDir
    产物输出目录，默认 <脚本所在目录>\dist

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\build.ps1

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\build.ps1 -Clean -OutDir D:\FnTune

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\dev.ps1
#>
[CmdletBinding()]
param(
    [switch]$Dev,
    [switch]$SkipTest,
    [switch]$SkipBundle,
    [switch]$Clean,
    [string]$OutDir = ''
)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
if (-not $root) { $root = Split-Path -Parent $MyInvocation.MyCommand.Path }
$srcTauri = Join-Path $root 'src-tauri'
if (-not $OutDir) { $OutDir = Join-Path $root 'dist' }

function Write-Step($msg) { Write-Host "`n==> $msg" -ForegroundColor Cyan }
function Write-Ok($msg)   { Write-Host "    [OK] $msg" -ForegroundColor Green }
function Write-Note($msg) { Write-Host "    [!!] $msg" -ForegroundColor Yellow }
function Write-Fail($msg) { Write-Host "    [XX] $msg" -ForegroundColor Red }

# ---------------------------------------------------------------- 找 cargo
function Find-Cargo {
    $cands = @()
    if ($env:CARGO_HOME) { $cands += (Join-Path $env:CARGO_HOME 'bin\cargo.exe') }
    $g = Get-Command cargo.exe -ErrorAction SilentlyContinue
    if ($g) { $cands += $g.Source }
    $cands += (Join-Path $env:USERPROFILE '.cargo\bin\cargo.exe')
    $cands += 'D:\Environment\cargo\bin\cargo.exe'
    foreach ($c in $cands) { if ($c -and (Test-Path $c)) { return $c } }
    return $null
}

# ------------------------------------------------- 探测 rustup / cargo 根目录
function Setup-RustHome {
    $bin = Split-Path $script:cargoFound -Parent
    if ($script:cargoFound -ieq 'D:\Environment\cargo\bin\cargo.exe') {
        if (-not $env:CARGO_HOME) { $env:CARGO_HOME = Split-Path $bin -Parent }
        if (-not $env:RUSTUP_HOME -and (Test-Path 'D:\Environment\rustup\toolchains' -PathType Container)) {
            $env:RUSTUP_HOME = 'D:\Environment\rustup'
        }
    }
    $env:PATH = "$bin;$env:PATH"
}

# ------------------------------------------------------- 找 MSVC / vcvarsall
function Find-VcVars {
    $cands = @()
    $vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
    if (Test-Path $vswhere) {
        $inst = & $vswhere -latest -products * `
            -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 `
            -property installationPath 2>$null
        if ($inst) {
            $vc = Join-Path $inst 'VC\Auxiliary\Build\vcvarsall.bat'
            if (Test-Path $vc) { $cands += $vc }
        }
    }
    foreach ($base in @('D:\Environment\VSBuildTools', 'C:\Program Files\Microsoft Visual Studio\2022',
                         'C:\Program Files (x86)\Microsoft Visual Studio\2022')) {
        foreach ($ed in @('Community', 'Professional', 'Enterprise', 'BuildTools')) {
            $vc = Join-Path $base "$ed\VC\Auxiliary\Build\vcvarsall.bat"
            if (Test-Path $vc) { $cands += $vc }
        }
    }
    foreach ($c in $cands) { if (Test-Path $c) { return $c } }
    return $null
}

# 在同一个 cmd 会话里加载 MSVC 环境并执行命令
function Invoke-InMsvc([string]$Command, [string]$WorkDir) {
    $bat = Join-Path $env:TEMP ("fntune_build_" + [guid]::NewGuid().ToString('N') + '.bat')
    $body = @'
@echo off
call "%VCVARS%" %ARCH%
if errorlevel 1 exit /b %ERRORLEVEL%
cd /d "%WORKDIR%"
if errorlevel 1 exit /b %ERRORLEVEL%
%CMD%
'@
    $body = $body.Replace('%VCVARS%', $script:vcvarsFound).Replace('%ARCH%', $script:msvcArch).Replace('%WORKDIR%', $WorkDir).Replace('%CMD%', $Command)
    # 追加显式退出码传递（cmd 的 ERRORLEVEL 不会自动成为进程退出码）
    $body = $body + "`r`nexit /b %ERRORLEVEL%`r`n"
    [System.IO.File]::WriteAllText($bat, $body, [System.Text.Encoding]::Default)
    try {
        # 用 cmd /c call，避免带空格路径的引号解析问题。
        # 注意：cmd 的输出会进入 PowerShell 的输出流，若直接 return 会把输出当返回值。
        # 这里用 Out-Host 打印输出，单独返回退出码。
        & cmd.exe /d /c "call `"$bat`"" | Out-Host
        return $LASTEXITCODE
    } finally {
        Remove-Item $bat -Force -ErrorAction SilentlyContinue
    }
}

# ------------------------------------------------------------ 工具链检查
Write-Step '检查工具链'

$script:cargoFound = Find-Cargo
if (-not $script:cargoFound) {
    Write-Fail '找不到 cargo。安装 Rust：winget install Rustlang.Rustup'
    exit 1
}
Setup-RustHome
Write-Ok "cargo: $script:cargoFound"
if ($env:RUSTUP_HOME) { Write-Ok "RUSTUP_HOME: $env:RUSTUP_HOME" }
if ($env:CARGO_HOME)   { Write-Ok "CARGO_HOME: $env:CARGO_HOME" }

$script:vcvarsFound = Find-VcVars
if (-not $script:vcvarsFound) {
    Write-Fail '找不到 MSVC 生成工具。安装：'
    Write-Fail '  winget install Microsoft.VisualStudio.2022.BuildTools --override "--quiet --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"'
    exit 1
}
Write-Ok "vcvars: $script:vcvarsFound"

# 固定目标，避免 Cargo 和 Tauri 在不同目录生成产物。
$target = $env:CARGO_BUILD_TARGET
if (-not $target) { $target = 'x86_64-pc-windows-msvc' }
$script:msvcArch = switch ($target) {
    'x86_64-pc-windows-msvc' { 'x64' }
    'i686-pc-windows-msvc' { 'x86' }
    'aarch64-pc-windows-msvc' { 'x64_arm64' }
    default { throw "不支持的 Windows MSVC 目标：$target" }
}

Push-Location -LiteralPath $srcTauri
try {
    $metadata = & $script:cargoFound metadata --format-version 1 --no-deps --locked
    if ($LASTEXITCODE -ne 0) { throw 'cargo metadata 失败' }
    $targetRoot = ($metadata | ConvertFrom-Json).target_directory
    if (-not $targetRoot -or -not [System.IO.Path]::IsPathRooted($targetRoot)) { throw 'Cargo 未返回有效的产物目录' }
    $env:CARGO_TARGET_DIR = $targetRoot
    $cli = & $script:cargoFound tauri --version
    if ($LASTEXITCODE -ne 0 -or "$cli" -notmatch '^tauri-cli 2\.') { throw '需要 Tauri v2 Cargo CLI' }
    Write-Ok "$cli · $target"
} finally {
    Pop-Location
}

if ($Dev) {
    Write-Step '开发模式（tauri dev：调试构建，不打包）'
    Write-Note 'Rust 改动自动重编译重启；client/ 前端改动需重跑本脚本（增量编译约 10s）'
    $cmd = '"{0}" tauri dev --target {1}' -f $script:cargoFound, $target
    $rc = Invoke-InMsvc "$cmd 2>&1" $srcTauri
    exit $rc
}

if (-not $SkipTest) {
    Write-Step '前端测试'
    $tests = @(Get-ChildItem -LiteralPath (Join-Path $root 'client') -Filter '*.test.mjs' -File)
    if (-not $tests) { throw '未找到前端测试' }
    $testFiles = @($tests | ForEach-Object { $_.FullName })
    & node --test @testFiles
    if ($LASTEXITCODE -ne 0) { throw '前端测试失败' }

    Write-Step 'Rust 测试'
    $rc = Invoke-InMsvc ('"{0}" test --locked --target {1} 2>&1' -f $script:cargoFound, $target) $srcTauri
    if ($rc -ne 0) { throw "cargo test 失败（exit $rc）" }
}

if ($Clean) {
    Write-Step '清理（cargo clean）'
    $rc = Invoke-InMsvc ('"{0}" clean --target {1} 2>&1' -f $script:cargoFound, $target) $srcTauri
    if ($rc -ne 0) { throw "cargo clean 失败（exit $rc）" }
}

Write-Step '打包（release）'
$release = Join-Path $targetRoot (Join-Path $target 'release')
$bundleDir = Join-Path $release 'bundle\nsis'
# ponytail: 以文件快照验证本次产物。并行发布时应为各构建指定独立的 CARGO_TARGET_DIR。
$priorInstallers = @{}
$bundleArgs = '--no-bundle'
if (-not $SkipBundle) {
    $bundleArgs = '--bundles nsis'
    foreach ($file in Get-ChildItem -LiteralPath $bundleDir -Filter '*setup.exe' -File -ErrorAction SilentlyContinue) {
        $priorInstallers[$file.FullName] = $file.LastWriteTimeUtc.Ticks
    }
}
$cmd = '"{0}" tauri build --target {1} {2} -- --locked' -f $script:cargoFound, $target, $bundleArgs
$rc = Invoke-InMsvc "$cmd 2>&1" $srcTauri
if ($rc -ne 0) { throw "打包失败（exit $rc）" }

Write-Step '收集产物'
$exe = Join-Path $release 'fntune.exe'
if (-not (Test-Path -LiteralPath $exe -PathType Leaf)) { throw "未找到产物：$exe" }
if (-not $SkipBundle) {
    $installers = @(Get-ChildItem -LiteralPath $bundleDir -Filter '*setup.exe' -File -ErrorAction SilentlyContinue |
        Where-Object { $priorInstallers[$_.FullName] -ne $_.LastWriteTimeUtc.Ticks })
    if ($installers.Count -ne 1) { throw "预期本次构建生成一个 NSIS 安装包，实际找到 $($installers.Count) 个" }
}

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
Copy-Item -LiteralPath $exe -Destination (Join-Path $OutDir 'FnTune.exe') -Force
Write-Ok "FnTune.exe  ->  $OutDir"
if (-not $SkipBundle) {
    $installer = $installers[0]
    Copy-Item -LiteralPath $installer.FullName -Destination (Join-Path $OutDir $installer.Name) -Force
    Write-Ok "$($installer.Name)  ->  $OutDir"
}
