# FnTune · 飞牛音乐桌面客户端

Windows 桌面客户端，连接局域网 fnOS 上的飞牛音乐服务（`trim.music`），浏览真实曲库并播放。

基于 `ui/` 的定稿设计实现（26 屏视觉稿、设计令牌、交互规范）。

> 📋 **完整功能清单与实现状态见 [FEATURES.md](FEATURES.md)** —— 已实现 29 项、未实现 27 项，另有第九节「假实现审计」与第十节逆向出的服务端接口备忘。
> 设计规范见 [ui/DESIGN.md](ui/DESIGN.md)。

---

## 现状

最小闭环已跑通并实机验证：连接 NAS（`https://<host>:5667`）→ 登录（独立音乐账号 / NAS 账号 OAuth）→ 浏览真实曲库（实测 2453 曲目 / 817 专辑 / 1142 歌手）→ 播放（含 DSD/DTS/APE 服务端转码）→ 歌词滚动 → 搜索 → 歌单与收藏读写 → 会话与播放状态持久化（令牌 DPAPI 加密）。

逐项证据见 [FEATURES.md 第一节](FEATURES.md#一已实现并实机验证29-项)。

---

## 目录

```
FnTune/
├─ ui/                    # 设计稿（只读）：DESIGN.md / prototype / png / tools
│  └─ icon/               # 应用图标源文件 icon.svg 与构建脚本；产物写到 src-tauri/icons/icon.ico
├─ client/                # 前端（零构建，静态文件）
│  ├─ index.html          # 设计令牌 + 全部 CSS，从 ui/prototype 迁移
│  ├─ app.js              # store + VIEWS[route]() + render()，从 ui/prototype 迁移
│  ├─ data.js             # IC 图标 66 枚 + PALS + mock 兜底数据
│  ├─ net.js              # 桥接层：invoke 封装、地址校验、字段映射、播放胶水
│  └─ *.test.mjs          # 自检（node --test，51 用例；scroll/csp 需 Chromium）
└─ src-tauri/
   ├─ Cargo.toml  tauri.conf.json  build.rs
   ├─ capabilities/default.json
   ├─ icons/icon.ico
   └─ src/
      ├─ main.rs          # 装配、E2E 钩子（仅 debug）
      ├─ api.rs           # probe/login/restore_session/logout/api + probe_report
      ├─ store.rs         # session/device/playback/settings 四份原子写
      ├─ secret.rs        # DPAPI 令牌加密
      ├─ tls.rs           # 严格模式 + 指纹
      ├─ oauth.rs         # NAS 账号 OAuth
      ├─ smtc.rs          # 原生 SMTC（⚠ 未编译，见 FEATURES.md 9.3）
      └─ media.rs         # fnmedia:// 协议代理（注入 token，透传 Range）
```

---

## 构建与运行

### 前置

| 依赖 | 版本 | 说明 |
|---|---|---|
| Rust | stable-x86_64-pc-windows-msvc | `rustup default stable-x86_64-pc-windows-msvc` |
| MSVC | VS 2022 Build Tools + C++ 工作负载 + Windows SDK | 链接 Rust 标准库所需 |
| WebView2 | 158.0.4370.61 | Windows 11 自带；旧系统需装 Evergreen Runtime |
| Node.js | 24+ | 仅用于 `tauri` CLI 与前端测试 |

`RUSTUP_HOME` / `CARGO_HOME` / VS Build Tools 可放在任意卷（本项目放在 D 盘）。

### 开发

```powershell
.\dev.ps1            # 或双击 dev.cmd
```

脚本自己找 cargo / rustup / MSVC，然后跑 `cargo tauri dev`：调试构建（本项目约 13s，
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

### 测试

```powershell
node --test client/*.test.mjs       # 前端（51 用例）
cd src-tauri && cargo test          # Rust（29 用例）
```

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

### 服务端接口要点（全部实测）

完整备忘见 [FEATURES.md 第十节](FEATURES.md#十服务端接口备忘逆向实测)，此处只列最容易踩坑的两条：

- **认证只有 `Cookie: music-token=<token>` 生效**，`Authorization: Bearer` / `?token=` 一律 `99999 INVALID TOKEN`。
- **参数名区分大小写且有历史包袱**：`favorite-track/create` 要 `trackGUID`（单数），`play-history/delete` 要 `trackGUIDs`（复数数组），`lyric/list` 要 `trackGUID`。写错不报参数错，而是静默 `100001 unknown error`。

---

## 已知限制

> 完整清单见 [FEATURES.md](FEATURES.md)。下表只列**影响日常使用**的部分。

| 限制 | 原因 | 计划 |
|---|---|---|
| 用户管理页是 mock | `/user/list` 未接 UI | 见 FEATURES.md 9.2 |
| 均衡器 / 频谱 / 响度均衡只有 UI 无数值实现 | 未接 WebAudio | 见 FEATURES.md 9.1 |
| 系统媒体键在 Windows 媒体面板可能不显示 | WebView2 不把 `navigator.mediaSession` 映射到 SMTC | Rust 侧 `windows` crate（`smtc.rs` 已有，未编译） |
| 托盘 / 最小化到托盘未接 | 未引入 `tauri-plugin-tray-icon` | 见 FEATURES.md 9.3 |
| 队列落盘截断 200 首 | `net.js` 硬编码 | 全量落盘 |
| 网格未虚拟化 | `vgrid` 只追加不回收 | 十万级曲库会卡 |
| 自签证书默认不校验 | fnOS 使用自签证书（`CN=fnOS`） | 已实现严格模式（导入 `server.pem`）；自动 TOFU 未做 |
| 未签名 exe | SmartScreen 会提示 | 代码签名 |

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

`invoke('probe_report', {msg})` 会把消息追加到 `%APPDATA%\FnTune\probe.log` 并输出到 stderr。前端未捕获异常、渲染失败、播放状态恢复已自动接入该通道。

---

## 许可与合规

客户端基于对 fnOS Web 端与 Go 二进制的逆向分析调用私有 API，仅适用于用户自己的 NAS。使用与再分发前请自行确认合规性。

第三方依赖：
- [hls.js](https://github.com/video-dev/hls.js) 1.7.4 — Apache-2.0，位于 `client/vendor/`（含 `HLS_LICENSE.txt`）
  仅用于播放服务端转码出的 fMP4 HLS（DSD/DTS/APE 等浏览器无法直接解码的格式）。
