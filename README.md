# FnTune · fnOS 音乐桌面客户端

[![CI](https://github.com/TTcheng/fntune/actions/workflows/ci.yml/badge.svg)](https://github.com/TTcheng/fntune/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)
[![Platform](https://img.shields.io/badge/platform-Windows%2010%20%2B%2011-0078D4)](https://learn.microsoft.com/microsoft-edge/webview2/)

<p align="center"><img src="docs/screenshots/home.png" width="880" alt="FnTune 首页：继续播放、最近添加与底部播放条"></p>

<p align="center"><sub>截图取自真实实现（原型 mock 数据）· <a href="docs/screenshots">全部 10 张</a> · <a href="docs/demo.webm">8 秒动图 webm</a>（1280×800 · 25fps，点开即播）</sub></p>

**界面好看、手感顺的 NAS 音乐客户端。**
连接你自己的 fnOS 音乐服务 —— 没有云端、没有订阅，曲库、封面、歌词都留在你自己的机器上。
Tauri 2 写的，不是 Electron：安装包约 2.5 MB，打开就用。

**定位：纯播放器。** 只负责连接自己的 NAS、浏览曲库与播放；管理端写操作、云账号/中继、多服务器等明确不做（完整清单见下方「明确不做」与 [FEATURES.md](FEATURES.md) 第十二节）。

> ⚠️ **本项目是非官方的第三方客户端**，与飞牛（fnOS）无隶属、授权或背书关系。
> 「飞牛」「fnOS」「飞牛音乐」「trim.music」等名称与标识归其各自权利人所有。
> 本项目不含任何厂商代码、账号或密钥；它只用一个**用户自己的账号**访问**用户自己的 NAS**。
> 接口细节来自对自有设备的观察，可能随时失效 —— 使用与再分发前请先读[许可与合规](#许可与合规)。

---

## 下载

Windows x64（安装包约 2.5 MB，NSIS）：

| 版本 | 安装包 |
|---|---|
| [v0.3.1](https://github.com/TTcheng/fntune/releases/tag/v0.3.1) | [FnTune_0.3.1_x64-setup.exe](https://github.com/TTcheng/fntune/releases/download/v0.3.1/FnTune_0.3.1_x64-setup.exe) |
| [v0.3.0](https://github.com/TTcheng/fntune/releases/tag/v0.3.0) | [FnTune_0.3.0_x64-setup.exe](https://github.com/TTcheng/fntune/releases/download/v0.3.0/FnTune_0.3.0_x64-setup.exe) |
| [v0.2.2](https://github.com/TTcheng/fntune/releases/tag/v0.2.2) | [FnTune_0.2.2_x64-setup.exe](https://github.com/TTcheng/fntune/releases/download/v0.2.2/FnTune_0.2.2_x64-setup.exe) |
| [v0.2.1](https://github.com/TTcheng/fntune/releases/tag/v0.2.1) | [FnTune_0.2.1_x64-setup.exe](https://github.com/TTcheng/fntune/releases/download/v0.2.1/FnTune_0.2.1_x64-setup.exe) |
| [v0.2.0](https://github.com/TTcheng/fntune/releases/tag/v0.2.0) | [FnTune_0.2.0_x64-setup.exe](https://github.com/TTcheng/fntune/releases/download/v0.2.0/FnTune_0.2.0_x64-setup.exe) |
| [v0.1.1](https://github.com/TTcheng/fntune/releases/tag/v0.1.1) | [FnTune_0.1.1_x64-setup.exe](https://github.com/TTcheng/fntune/releases/download/v0.1.1/FnTune_0.1.1_x64-setup.exe) |
| [v0.1.0](https://github.com/TTcheng/fntune/releases/tag/v0.1.0) | [FnTune_0.1.0_x64-setup.exe](https://github.com/TTcheng/fntune/releases/download/v0.1.0/FnTune_0.1.0_x64-setup.exe) |

安装包未做代码签名，Windows SmartScreen 可能提示「未知发布者」，选「更多信息 → 仍要运行」即可。
需要 Windows 10/11 与 WebView2（Windows 11 自带）。

---

## 为什么是 FnTune

| | |
|---|---|
| **界面是设计出来的** | 26 屏定稿设计稿落地，三栏布局 + 深浅两套主题 + 5 套强调色，全部由设计令牌驱动。 |
| **轻，且流畅** | Tauri 2 + 零构建静态前端，不是 Electron：安装包约 2.5 MB；表格与网格都窗口化渲染，高频反馈走局部重绘。 |
| **直连自己的 NAS** | 没有云端、没有订阅、没有账号市场。装上、填上 NAS 地址就能用；曲库与元数据一个字节都不外发。 |
| **浏览器放不下的也能播** | DSD / DTS / APE 由服务端转成 fMP4 HLS，WebView2 里照样出声 —— 很多客户端到这一步就放弃了。 |
| **整轨 CUE 自动拆曲** | 一个 `.cue` 整轨文件自动识别并拆成多首，专辑页直接列出每个分轨与时长。 |
| **真·Hi-Res 标识** | 采样率 / 位深 / 码率取自服务端 `audioSpec`，24bit/192kHz、DSD64 一眼可见，不是自己编的。 |
| **记得你上次听到哪** | 关掉再开回到上次那首、那个位置（保持暂停），连队列和音量一起恢复。 |
| **令牌只留在本机** | 会话令牌用 Windows DPAPI 加密落盘，只有当前用户能解；WebView2 侧永远拿不到它。 |
| **也能按目录逛** | 除了曲库列表，直接按 NAS 上的真实目录树浏览音乐目录、逐级下钻。 |

---

## 设计与手感

**好看** —— 这不是「先能用再说」的界面。`ui/` 下有 26 屏定稿设计稿与一份设计规范（令牌 / 组件 / 交互 / 验收标准），实现按它落地：三栏布局、曲目表、专辑墙、四宫格歌单、沉浸播放页、目录树共用同一套圆角、阴影与间距规则；深色 / 浅色两套主题 + 5 套强调色全部由 CSS 变量驱动，换主题不改一处结构。

**流畅** —— 选 Tauri 2 而不是 Electron，前端零构建、纯静态资源：安装包 2.3 MB、可执行文件 9.6 MB，冷启动快、内存小。列表用窗口化渲染（只画视口内的行 + 24 行预渲染），曲库到十万首也不会一次性铺满 DOM；提示条、搜索框这些高频反馈走局部重绘（只换那一个节点），不整页刷新，所以输入时不会掉光标、滚动不会跳。

---

## 界面一览

| 音乐库 | 专辑 |
|---|---|
| ![音乐库](docs/screenshots/library.png) | ![专辑](docs/screenshots/albums.png) |

| 沉浸播放页 | 歌曲「更多」菜单 |
|---|---|
| ![沉浸播放页](docs/screenshots/player.png) | ![更多菜单](docs/screenshots/more-menu.png) |

| 文件夹目录树 | 搜索 |
|---|---|
| ![文件夹](docs/screenshots/folders.png) | ![搜索](docs/screenshots/search.png) |

> 截图取自真实实现，曲目为原型 mock 数据；连接自己的 NAS 后即为真实曲库。
> 重新生成：`cd ui/tools && node screenshots.mjs`。

---

## 功能一览

完整状态与逐条证据见 [FEATURES.md](FEATURES.md)（已实现 39 项 / 待做 4 项 / 明确不做 12 项，含假实现审计）。

**连接与账号**　地址校验与归一化 · 独立音乐账号登录 · 会话持久化与自动恢复 · 令牌 DPAPI 加密

**曲库浏览**　曲目 / 专辑 / 歌手 / 风格四类列表 · 真实封面（缺失时生成式兜底）· 专辑 / 歌手 / 风格详情 · 文件夹目录树 · 服务端搜索（四 tab + 关键词高亮 + 搜索历史）· 歌单

**播放**　直连播放（Range / seek）· DSD / DTS / APE 服务端转码 HLS · 整轨 CUE 拆曲 · 歌词滚动（高亮 / 居中 / 点击跳转 / 偏移与字号）· 播放队列（增删 / 排序 / 清空）· 四种播放模式 · 播放状态持久化与恢复 · 沉浸播放页 · **实时频谱** · **10 段均衡器** · **响度均衡**

**写操作**　收藏（单曲 / 整专辑 / 批量）· 歌单增删改与曲目增删 · 播放历史清理

**体验**　命令面板（`Ctrl+K`）· 快捷键 · 深色 / 浅色 / 跟随系统 + 5 套强调色 · **液态玻璃 / 高级动画开关** · **简体中文 / 繁體中文 / English 界面语言（即时切换 + 托盘同步）** · 系统媒体控制（原生 SMTC + `navigator.mediaSession` 兜底）· 托盘驻留（关闭到托盘）· 单实例 · 断线自动重连 · **自动更新检测**（GitHub Releases）

**工具**　音乐库管理（管理员可见）· NSIS 安装包 · 端到端自动化钩子（仅 debug 构建）

**还没做的**（见 FEATURES.md）：mDNS 自动发现 · 访问码 · 下载到本地 · 代码签名

**明确不做（非目标）**：歌词翻译 · 用户管理 · 刮削 / 校正元数据 · 共享库管理 · 服务器写配置 · 歌词下载任务 · fnID / 公网中继 · 多服务器切换 · 任务栏 JumpList · 深链 · 自动 TOFU · 日志面板

---

## 快速开始

```powershell
git clone https://github.com/TTcheng/fntune.git
cd fntune
.\dev.ps1            # 自动找 cargo / rustup / MSVC，跑 cargo tauri dev
```

装好 [Rust](https://rustup.rs/)（stable-x86_64-pc-windows-msvc）、[VS 2022 Build Tools](https://visualstudio.microsoft.com/downloads/)（C++ 工作负载 + Windows SDK）和 WebView2（Windows 11 自带）即可。启动后在登录页填 NAS 地址（`nas.local:5667` 形式）与音乐账号，之后就是本地曲库 —— 没有云端要注册。

打包安装包：

```powershell
.\build.ps1          # release + NSIS → dist\FnTune_0.3.1_x64-setup.exe
```

---

## 目录

```
FnTune/
├─ client/                # 前端（零构建，静态文件）
│  ├─ index.html          # 设计令牌 + 全部 CSS，从 ui/prototype 迁移
│  ├─ app.js              # store + VIEWS[route]() + render()，从 ui/prototype 迁移
│  ├─ data.js             # IC 图标 66 枚 + PALS + mock 兜底数据
│  ├─ i18n.js / locales/  # 三语界面核心与简体 / 繁體 / English 文案目录
│  ├─ net.js              # 桥接层：invoke 封装、地址校验、字段映射、播放胶水
│  ├─ vendor/             # hls.js 1.7.4（Apache-2.0，含许可声明）
│  └─ *.test.mjs          # 自检（node --test，121 用例；部分需 Chromium）
├─ src-tauri/
│  ├─ Cargo.toml  tauri.conf.json  build.rs
│  ├─ capabilities/default.json
│  ├─ icons/icon.ico
│  └─ src/
│     ├─ main.rs          # 装配、E2E 钩子（仅 debug）
│     ├─ api.rs           # probe/login/restore_session/logout/api + probe_report
│     ├─ i18n.rs          # 用户可见错误的结构化错误码
│     ├─ store.rs         # session/device/playback/settings 四份原子写
│     ├─ secret.rs        # DPAPI 令牌加密
│     ├─ tls.rs           # 严格模式 + 指纹
│     ├─ smtc.rs          # 原生 SMTC 发布端（媒体面板 / 媒体键）
│     ├─ smtc_core.rs     # SMTC 纯逻辑（时间轴 / 按钮映射 / 元数据去重）
│     ├─ tray.rs          # 托盘图标与菜单（关闭窗口隐藏到托盘）
│     ├─ log_rotate.rs    # probe.log 按日期轮转（probe-YYYY-MM-DD.log）
│     ├─ media_core.rs    # 媒体窗口读取纯逻辑
│     └─ media.rs         # fnmedia:// 协议代理（注入 token，透传 Range）
├─ ui/                    # 设计稿（只读）：DESIGN.md / prototype / tools / icon
├─ docs/                  # 截图与演示
└─ FEATURES.md  ARCHITECTURE_REVIEW.md  CHANGELOG.md
```

---

## 构建与测试

### 前置

| 依赖 | 版本 | 说明 |
|---|---|---|
| Rust | stable-x86_64-pc-windows-msvc | `rustup default stable-x86_64-pc-windows-msvc` |
| MSVC | VS 2022 Build Tools + C++ 工作负载 + Windows SDK | 链接 Rust 标准库所需 |
| WebView2 | Evergreen Runtime | Windows 11 自带；旧系统需装 Evergreen Runtime |
| Node.js | 24+ | 仅用于前端测试与设计工具 |

`RUSTUP_HOME` / `CARGO_HOME` / VS Build Tools 可装在任意位置 —— `dev.ps1` 与 `build.ps1` 会依次尝试
`$env:CARGO_HOME` → `PATH` → `%USERPROFILE%\.cargo\bin` → `D:\Environment\cargo\bin`，
VS 则查 `D:\Environment\VSBuildTools` 与默认安装目录。都不存在时请自行安装或改脚本里的候选路径。

### 开发

```powershell
.\dev.ps1            # 或双击 dev.cmd
```

脚本自己找 cargo / rustup / MSVC，然后跑 `cargo tauri dev`：调试构建（增量约 13s，
release 打包约 2min），不写 `dist/`。`src-tauri/` 的改动会自动重编译重启；
`client/` 的前端改动要重跑 `dev.ps1`（增量约 5s）。

> ⚠️ **必须用 `cargo tauri dev` / `dev.ps1`**，不要用裸 `cargo build`。
> 前端资源在编译期嵌入 exe；裸 `cargo build` 不会感知 `client/` 的变化，会跑旧资源
> （若必须用，先 `cargo clean -p fntune`）。

### 打包

```powershell
.\build.ps1              # release + NSIS 安装包 → dist\
.\build.ps1 -SkipBundle  # 只出 FnTune.exe，跳过 NSIS
.\build.ps1 -SkipTest    # 跳过前端 / Rust 测试
```

NSIS 只占约 3s，构建时间几乎全在 release 编译（`lto = true`）；日常改代码用 `dev.ps1`。
安装包约 2.3 MB。**产物未做代码签名**，Windows SmartScreen 可能提示 —— 见[已知限制](#已知限制)。

### 测试

```powershell
node --test client/*.test.mjs       # 前端（121 用例）
cd src-tauri && cargo test          # Rust（30 用例）
```

部分前端用例需要 Chromium（`scroll` / `csp` / `ctxmenu` / `ctxkinds` / `playbar` / `searchclear` / `foldertree` / `spectrum` / `audiosettings` / `update`）：

```bash
cd ui/tools && npm install && npx playwright-core install chromium
```

缺浏览器时这些用例**自动跳过**；设置 `FNTUNE_REQUIRE_BROWSER=1` 可让缺浏览器直接报错（CI 用这个）。

---

## 架构要点

### 播放状态的恢复策略

启动后**直接回到上次播放的曲目与位置，但保持暂停**（不自动出声、不弹窗）。

- 状态存在 `%APPDATA%\FnTune\playback.json`：队列 guid 列表、当前曲目、位置（秒）、音量、播放模式。
- 落盘时机：切歌/播放/暂停/seek/音量/模式/队列变更后 1.5s 防抖，播放中每 10s，退出前 flush 一次。
- 恢复时把队列里已不存在的 guid 过滤掉；当前曲目已从服务器删除则放弃恢复，退回默认状态。
- 媒体只预载元数据（`load()` + `loadedmetadata` 后 seek），不调用 `play()`。

四份状态文件（`session` / `device` / `playback` / `settings`）各自原子写，写 `*.tmp` → `fsync` → 旧文件存 `.bak` → `rename`。播放状态落盘不经过令牌，退出登录也不会丢队列。

### 为什么用 Rust 侧代理媒体

WebView2 里的 `<audio>`/`<img>` 无法携带 Cookie，而 fnOS 的封面与音频接口都要求 `music-token`；且 API 响应带 `cross-origin-embedder-policy: require-corp`，跨域直连必被拦。

因此注册了 `fnmedia://` 自定义协议，由 Rust 代理到 NAS 并注入 token：

```
<img src="http://fnmedia.localhost/cover?coverId=track_xxx">
<audio src="http://fnmedia.localhost/track/<guid>">
        ↓ fnmedia 协议处理器（Rust）
        ↓ 注入 Cookie: music-token=…，透传 Range
   https://<nas>:5667/music/api/v1/static/cover | /track/stream
```

> Windows 上 Tauri 2 把自定义 scheme 映射为 `http://<scheme>.localhost`，不是 `fnmedia://`。写错会导致 WebView2 完全不请求（`MEDIA_ERR_SRC_NOT_SUPPORTED`）。

### 为什么前端零构建

`ui/DESIGN.md` §9 要求「无外部资源、无构建」。`app.withGlobalTauri: true` 让静态页面直接拿到 `window.__TAURI__`，因此不需要 Vite/npm 依赖，UI 改动刷新即见。

### 服务端接口要点（基于自有 NAS 实测）

完整备忘见 [FEATURES.md 第十节](FEATURES.md#十服务端接口备忘基于自有-nas-实测)，此处只列最容易踩坑的两条：

- **认证只有 `Cookie: music-token=<token>` 生效**，`Authorization: Bearer` / `?token=` 一律 `99999 INVALID TOKEN`。
- **参数名区分大小写且有历史包袱**：`favorite-track/create` 要 `trackGUID`（单数），`play-history/delete` 要 `trackGUIDs`（复数数组），`lyric/list` 要 `trackGUID`。写错不报参数错，而是静默 `100001 unknown error`。

---

## 已知限制

> 完整清单见 [FEATURES.md](FEATURES.md)。下表只列**影响日常使用**的部分。

| 限制 | 原因 | 计划 |
|---|---|---|
| 均衡器 / 频谱 / 响度均衡 | 已接 WebAudio（2026-12-12） | — |
| 托盘 / 单实例 / SMTC 尚未实机验收 | 已在 Windows 目标通过类型检查，未在真实 Windows 上跑 | 需要一次真实设备验收（媒体键 / 锁屏 / 操作中心 / 关闭到托盘 / 二次启动） |
| 自签证书默认不校验 | fnOS 使用自签证书（`CN=fnOS`） | 已实现严格模式（导入 `server.pem`）；自动 TOFU 明确不做 |
| 未签名 exe | SmartScreen 会提示 | 代码签名（尚未进行） |

---

## 开发辅助

### E2E 钩子（仅 debug 构建）

UI 自动化工具无法向 WebView2 注入键盘文本，因此 debug 构建支持用环境变量驱动登录：

```powershell
$env:FT_E2E_ADDR = Read-Host 'NAS 地址'
$env:FT_E2E_USER = Read-Host '测试账号'
$env:FT_E2E_PASS = [System.Net.NetworkCredential]::new('', (Read-Host '测试密码' -AsSecureString)).Password
cargo tauri dev
```

应用会自行填表并提交登录，然后切到音乐库、播放第一首，并把播放状态写到
`%APPDATA%\FnTune\probe.log`（如 `E2E playback {"src":"http://fnmedia.localhost/track/…","duration":338.5,…}`）。

release 构建不含此逻辑（整个 setup 块被 `cfg(debug_assertions)` 剔除）。

### 诊断通道

`invoke('probe_report', {msg})` 会把消息追加到 `%APPDATA%\FnTune\probe.log` 并输出到 stderr；跨天后首次写入会把旧文件归档为 `probe-YYYY-MM-DD.log`（活跃文件仍叫 `probe.log`）。前端未捕获异常、渲染失败、播放状态恢复已自动接入该通道。

### 截图与演示

```bash
cd ui/tools
node screenshots.mjs    # → docs/screenshots/*.png（README 用图）
node demo.mjs           # → docs/demo.webm + docs/demo.gif（需 ffmpeg 转 gif）
```

---

## 许可与合规

本项目以 [Apache License 2.0](LICENSE) 发布。

**关于接口**：客户端调用的是 fnOS 音乐服务的**私有 API**，这些接口的形状与参数名来自对**用户自己设备**的观察与实测（见 [FEATURES.md 第十节](FEATURES.md#十服务端接口备忘基于自有-nas-实测)），不含任何厂商代码、账号或密钥，也不绕过任何 DRM 或访问控制 —— 用户用自己的账号访问自己的数据。接口没有公开文档，可能随时变化或失效。

**给使用者**：请自行确认所在地区与厂商条款下的使用与再分发合规性；本项目作者不对使用本客户端产生的任何后果负责。

**商标**：「飞牛」「fnOS」「飞牛音乐」「trim.music」及相关标识归其权利人所有。本项目为非官方第三方客户端，与飞牛无隶属、授权或背书关系。

**第三方组件**：见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)（hls.js — Apache-2.0，随包分发；playwright-core — Apache-2.0，仅开发期；Rust 依赖树见 `src-tauri/Cargo.lock`）。

**界面设计**：视觉与交互参考了 [ieaseMusic](https://github.com/) 的公开界面，代码与素材未直接取自其仓库。

---

## 参与

| 文件 | 内容 |
|---|---|
| [CONTRIBUTING.md](CONTRIBUTING.md) | 开发环境、测试、代码约定、提 PR 流程 |
| [SECURITY.md](SECURITY.md) | 漏洞报告渠道、本地凭据与数据的存放位置与保护方式 |
| [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) | 行为准则 |
| [CHANGELOG.md](CHANGELOG.md) | 更新日志 |

CI：GitHub Actions 跑 Linux 前端（含 Chromium 回归）与 Windows Rust 两组，见 [`.github/workflows/ci.yml`](.github/workflows/ci.yml)。
