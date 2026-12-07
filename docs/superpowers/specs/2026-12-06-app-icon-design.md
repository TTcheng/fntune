# FnTune 应用图标设计

日期：2026-12-06 定稿 · 2026-12-07 改为透明底

## 目标

`src-tauri/icons/icon.ico` 是一枚**透明底**的红色渐变牛角音符标记，同时用于：

- Windows 可执行文件与安装包图标（`src-tauri/icons/icon.ico`）
- 应用内标题栏左上角（`client/app-icon.svg`）

## 设计决定

| 项 | 决定 | 理由 |
|---|---|---|
| 背景 | **透明**，无底板、无描边、无辉光 | 深浅任务栏底上都能自适应，不需要为两种底色各出一版 |
| 主体 | 单条渐变构成的牛角 + 音符 | 一条 `#e0303f → #ff8a95` 渐变贯穿整个标记（左下深、右上浅） |
| 牛角 | 右侧大角兼作符尾，左侧小角呼应；无牛脸 | 避免近似第三方商标，也避免过于具象 |
| 角与符杆 | 留 16px 透明缝 | 保证小尺寸下仍能分辨结构，不糊成一团 |
| 图形来源 | 原创几何路径 | 不使用 fnOS 官方标识 |
| 应用内 logo | 同一份 `icon.svg` 同步到 `client/app-icon.svg` | 标题栏与任务栏是同一枚标记 |

## 交付物

| 文件 | 说明 |
|---|---|
| `ui/icon/icon.svg` | 唯一设计源文件（1024×1024 viewBox，纯矢量，无外部资源） |
| `client/app-icon.svg` | `icon.svg` 的副本，标题栏用 `<img>` 加载 |
| `ui/icon/icon-1024.png` | 由 SVG 渲染的 1024×1024 透明底 PNG |
| `src-tauri/icons/icon.ico` | 六尺寸帧（16/24/32/48/64/256），32 位 RGBA；打包入口 |
| `ui/icon/preview.png` | 各尺寸预览拼图 |

`src-tauri/tauri.conf.json` 已指向 `icons/icon.ico`，无需改配置。

## 生成方式

`ui/icon/build-icon.mjs`（Node，零新增依赖）：

1. 用 `ui/tools/node_modules/playwright-core` 的 Chromium 把 `icon.svg` 渲染成各尺寸 PNG（2× 超采样后缩小）。
2. `ui/icon/ico.mjs` 负责 ICO 容器打包与解析（纯函数，可单测）。
3. 复制一份 SVG 到 `client/app-icon.svg`，并重新打开 `icon.ico` 校验：六帧齐全、均 RGBA、256 帧不是空图。

**所有尺寸用同一份 SVG**，不再为小尺寸单独去辉光去投影 —— 透明底方案下小尺寸同样清晰。

## 验收标准

- `icon.ico` 含六个尺寸帧，Windows 资源管理器与任务栏显示正常。
- 16px 至少能看出音符轮廓与一道红色。
- 深浅任务栏底上都有清晰边界（靠形状本身，不靠底板）。
- `node ui/icon/build-icon.mjs` 能从 `icon.svg` 重建出同样的 `icon.ico`、`icon-1024.png` 与 `client/app-icon.svg`。
- `ui/icon/build-icon.test.mjs` 断言 `client/app-icon.svg` 与 `icon.svg` 完全一致。

## 不做的事

- 不做 macOS / Linux 图标（项目只打包 Windows NSIS）。
- 不重新打包安装包（用户自行跑 `.\build.ps1`）。
