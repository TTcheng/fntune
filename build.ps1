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
      cargo      : PATH -> CARGO_HOME -> %USERPROFILE%\.cargo\bin -> D:\Environment\cargo\bin
      RUSTUP_HOME: %RUSTUP_HOME% -> D:\Environment\rustup -> %USERPROFILE%\.rustup
      MSVC       : vswhere 查询 -> 常见安装目录
      Windows SDK: 由 vcvarsall.bat 自动设置

    注意：本文件必须保存为 UTF-8 with BOM，否则 Windows PowerShell 5.1
    会按 GBK 解析中文注释，导致语法错误。

.PARAMETER SkipTest
    跳过测试（仅打包）

.PARAMETER SkipBundle
    只编译 exe，不打 NSIS 安装包（更快）

.PARAMETER Clean
    打包前 cargo clean

.PARAMETER OutDir
    产物输出目录，默认 <脚本所在目录>\dist

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\build.ps1

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\build.ps1 -Clean -OutDir D:\FnTune
#>
[CmdletBinding()]
param(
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
    if (-not $env:RUSTUP_HOME) {
        foreach ($rh in @('D:\Environment\rustup', (Join-Path $env:USERPROFILE '.rustup'))) {
            if (Test-Path $rh) { $env:RUSTUP_HOME = $rh; break }
        }
    }
    if (-not $env:CARGO_HOME) {
        foreach ($ch in @('D:\Environment\cargo', (Join-Path $env:USERPROFILE '.cargo'))) {
            if (Test-Path $ch) { $env:CARGO_HOME = $ch; break }
        }
    }
    # rustup 需要 PATH 里能找到 rustup.exe
    if ($env:CARGO_HOME) {
        $bin = Join-Path $env:CARGO_HOME 'bin'
        if ((Test-Path $bin) -and ($env:PATH -notlike "*$bin*")) {
            $env:PATH = "$bin;$env:PATH"
        }
    }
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
call "%VCVARS%" x64 >nul 2>&1
cd /d "%WORKDIR%"
%CMD%
'@
    $body = $body.Replace('%VCVARS%', $script:vcvarsFound).Replace('%WORKDIR%', $WorkDir).Replace('%CMD%', $Command)
    # 追加显式退出码传递（cmd 的 ERRORLEVEL 不会自动成为进程退出码）
    $body = $body + "`r`nexit /b %ERRORLEVEL%`r`n"
    [System.IO.File]::WriteAllText($bat, $body, [System.Text.Encoding]::Default)
    try {
        # 用 cmd /c call，避免带空格路径的引号解析问题。
        # 注意：cmd 的输出会进入 PowerShell 的输出流，若直接 return 会把输出当返回值。
        # 这里用 Out-Host 打印输出，单独返回退出码。
        & cmd.exe /c "call `"$bat`"" | Out-Host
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

# ------------------------------------------------------------------ 测试
if (-not $SkipTest) {
    Write-Step '前端测试'
    $fail = 0
    $tests = Get-ChildItem (Join-Path $root 'client') -Filter '*.test.mjs' -ErrorAction SilentlyContinue
    if ($tests) {
        foreach ($t in $tests) {
            $out = & node --test $t.FullName 2>&1
            $code = $LASTEXITCODE
            $p = ($out | Select-String -Pattern '^. (pass|fail) ' | ForEach-Object { $_.Line.Trim() }) -join '  '
            Write-Host "    $($t.Name): $p"
            if ($code -ne 0) { $fail++ ; Write-Fail "$($t.Name) 失败" }
        }
        if ($fail -gt 0) { Write-Fail "$fail 个前端测试文件失败"; exit 1 }
        Write-Ok '前端测试通过'
    } else {
        Write-Note '未找到 *.test.mjs，跳过前端测试'
    }

    Write-Step 'Rust 测试'
    # 注意：cargo 的测试结果输出到 stderr，必须 2>&1 合并，
    # 否则 PowerShell 只拿到 stdout（空），且 $LASTEXITCODE 取到的是 cmd 的状态
    $rc = Invoke-InMsvc ("`"$script:cargoFound`" test --quiet 2>&1") $srcTauri
    if ($rc -ne 0) { Write-Fail 'cargo test 失败'; exit 1 }
    Write-Ok 'Rust 测试通过'
}

# ------------------------------------------------------------------ 清理
if ($Clean) {
    Write-Step '清理（cargo clean）'
    Invoke-InMsvc ("`"$script:cargoFound`" clean") $srcTauri | Out-Null
    Write-Ok '已清理'
}

# ------------------------------------------------------------------ 打包
Write-Step '打包（release）'
if ($SkipBundle) {
    $cmd = '"{0}" build --release' -f $script:cargoFound
} else {
    $cargoTauri = Join-Path (Split-Path $script:cargoFound -Parent) 'cargo-tauri.exe'
    if (Test-Path $cargoTauri) {
        $cmd = "`"$cargoTauri`" build"
    } else {
        $cmd = '"{0}" tauri build' -f $script:cargoFound
    }
}
$rc = Invoke-InMsvc "$cmd 2>&1" $srcTauri
if ($rc -ne 0) { Write-Fail "打包失败（exit $rc）"; exit 1 }

# ---------------------------------------------------------- 收集产物
Write-Step '收集产物'
$targetRoot = $env:CARGO_TARGET_DIR
if (-not $targetRoot) {
    $cfg = Join-Path $root '.cargo\config.toml'
    if (Test-Path $cfg) {
        $m = Select-String -Path $cfg -Pattern "target-dir\s*=\s*'([^']+)'" | Select-Object -First 1
        if ($m) {
            $p = $m.Matches[0].Groups[1].Value
            if (-not [System.IO.Path]::IsPathRooted($p)) { $p = Join-Path $root $p }
            $targetRoot = $p
        }
    }
}
if (-not $targetRoot) { $targetRoot = Join-Path $srcTauri 'target' }

$exe = Join-Path $targetRoot 'release\fntune.exe'
if (-not (Test-Path $exe)) { Write-Fail "未找到产物：$exe"; exit 1 }

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
Copy-Item $exe (Join-Path $OutDir 'FnTune.exe') -Force
Write-Ok "FnTune.exe  ->  $OutDir"

$nsis = Get-ChildItem (Join-Path $targetRoot 'release\bundle') -Recurse -Filter '*setup.exe' -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTime -Descending | Select-Object -First 1
if ($nsis) {
    Copy-Item $nsis.FullName (Join-Path $OutDir $nsis.Name) -Force
    Write-Ok "$($nsis.Name)  ->  $OutDir"
}

Write-Host "`n完成。" -ForegroundColor Green
Get-ChildItem $OutDir | Select-Object Name, @{n='MB';e={[math]::Round($_.Length/1MB,2)}}, LastWriteTime | Format-Table -AutoSize