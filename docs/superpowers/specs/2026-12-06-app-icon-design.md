# FnTune 应用图标设计

日期：2026-12-06
状态：待评审

## 目标

把 `src-tauri/icons/icon.ico`（当前是深色圆角方块 + 纯红色方块的占位图）替换为正式图标：
深色玻璃底板上，一个白色八分音符，符尾由一支红色渐变牛角构成，符杆左侧另有一支小牛角。

## 设计决定

| 项 | 决定 | 理由 |
|---|---|---|
| 风格 | Win11 质感：深色玻璃底板 + 前景投影 + 高光描边 | 用户选定 |
| 主体 | 白色八分音符（符头 + 符杆），占画面主要面积 | 用户反馈「音符太小、音乐属性不够」 |
| 牛角 | 右侧大角兼作符尾，左侧小角呼应；无牛脸 | 用户反馈「太具象/太卡通」 |
| 配色 | 底板 `#34303f → #15121b`；牛角 `#e0303f → #ff8a95`；音符 `#ffffff → #e6e3ef` | 底色取自 `ui/DESIGN.md` 的 `--bg`/`--panel`；红色取自应用内 logo 的强调色 |
| 牛角图形 | 原创几何路径，不使用 fnOS 官方标识 | 避免近似第三方商标 |
| 应用内 logo | 不改动（标题栏 / 登录页仍是红色渐变块 + 白色音符） | 用户选定的交付范围不含前端改动 |

底板另有两层氛围：音符背后一块模糊的红色环境辉光（`#ff4d5e`，opacity .30，blur 90），以及一圈内侧高光描边（顶部白 30% → 中段 5% → 底部 12%）。

## 交付物

| 文件 | 说明 |
|---|---|
| `src-tauri/icons/icon.svg` | 可编辑源文件（1024×1024 viewBox，纯矢量，无外部资源） |
| `src-tauri/icons/icon-1024.png` | 由 SVG 渲染的 1024×1024 透明底 PNG |
| `src-tauri/icons/icon.ico` | 替换现文件，含 16 / 24 / 32 / 48 / 64 / 256 六个尺寸帧，32 位 RGBA |
| `docs/icon/preview.png` | 各尺寸在深色 / 浅色任务栏底上的预览拼图 |

`src-tauri/tauri.conf.json` 已指向 `icons/icon.ico`，无需改配置。

## 生成方式

`src-tauri/icons/build-icon.mjs`（Node，零新增依赖）：

1. 用 `ui/tools/node_modules/playwright-core` 里的 Chromium 把 `icon.svg` 渲染成各尺寸 PNG（2× 超采样后缩小）。
2. 把各尺寸 PNG 打包成 `icon.ico`。
3. 重新打开 `icon.ico` 校验：六个尺寸帧齐全、均为 RGBA、256 帧不是空图。

尺寸 ≤ 32px 的帧去掉环境辉光与投影（只保留底板、牛角、音符），避免小尺寸下暗部发糊。

`docs/icon/candidates/` 是选型过程的草图与对比图，定稿后删除，不进交付物。

## 验收标准

- `icon.ico` 含 16 / 24 / 32 / 48 / 64 / 256 六个尺寸帧，Windows 资源管理器与任务栏显示正常。
- 32px 及以上能分辨「白色音符 + 红色牛角」；16px 至少能看出白色音符与一道红色。
- 浅色与深色任务栏底上都有清晰边界（底板与背景不融成一团）。
- 重新运行 `node src-tauri/icons/build-icon.mjs` 能从 `icon.svg` 重建出同样的 `icon.ico` 与 `icon-1024.png`。

## 不做的事

- 不改 `client/` 前端里的标题栏 / 登录页 logo。
- 不改 `tauri.conf.json`、不重新打包安装包（用户可自行跑 `.\build.ps1`）。
- 不做 macOS / Linux 图标（项目只打包 Windows NSIS）。
