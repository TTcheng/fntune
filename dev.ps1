<#
.SYNOPSIS
    FnTune 开发模式一键启动。

.DESCRIPTION
    复用 build.ps1 里的工具链探测（cargo / rustup / MSVC / Windows SDK），
    然后执行 cargo tauri dev：调试构建、不打包、不写 dist。

    调试构建比 release 快一个数量级（本项目约 13s 对 2min）。
    src-tauri/ 的改动会自动重编译并重启窗口；
    client/ 的前端改动要重跑本脚本（增量编译约 5s）。
    关闭窗口即退出（进程随之结束）。

    注意：本文件必须保存为 UTF-8 with BOM，否则 Windows PowerShell 5.1
    会按 GBK 解析中文注释，导致语法错误。

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\dev.ps1
#>
[CmdletBinding()]
param()
& (Join-Path $PSScriptRoot 'build.ps1') -Dev
exit $LASTEXITCODE
