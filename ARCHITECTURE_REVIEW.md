# FnTune 架构审核报告

> 2026-12-06 的一次性架构走查，2026-12-07 复核。
> **P0 与 P1 全部已修**（`3b815d8`）；P2 剩 **8 项开放**。
> 看现状直接跳 [§5 剩余整改项](#5-剩余整改项)，原始诊断留在 [§3](#3-关键问题清单诊断快照)。

## 0. 一句话结论

原报告提出的 P0/P1 全部已修。`setup()` 覆盖与封面兜底被 CSP 拦掉这两项也已修（2026-12-07）。仍需处理的是：队列落盘截断、`probe.log` 无轮转，以及 §5 的健壮性项。

**新增问题不写进本报告**，记到 [FEATURES.md](FEATURES.md) 第九节（假实现审计）。

---

## 审核元信息

| 项 | 内容 |
|---|---|
| 审核对象 | FnTune（Windows 桌面客户端，连接局域网 fnOS 飞牛音乐服务） |
| 原始审核基线 | `29893d0`（*Fix playback races and session lifecycle boundaries*） |
| 本次复核版本 | `5732643`（连接方式识别与用户菜单定位修复） |
| 审核日期 | 2026-12-06 |
| 审核范围 | `src-tauri/src/{main,api,media,oauth,tls,secret,smtc}.rs`、`client/{index.html,data.js,net.js,app.js}`、`src-tauri/{Cargo.toml,tauri.conf.json,capabilities/default.json}`、`client/vendor/hls.light.min.js`、现有测试、`README.md` / `FEATURES.md` |
| 审核方式 | 静态全量走查（源码 + 配置 + 文档交叉核对、调用链追踪）+ 前端测试实跑 |
| 前端验证 | `29893d0` 的 `net.test.mjs` 与 `lifecycle.test.mjs` 分别通过 10 项和 4 项。复核版本执行 `node --test client/*.test.mjs`，通过 17 项。 |
| 未验证 | 复核环境可用 Cargo 和 Rustc。`cargo test --locked --offline` 因 `md5` 缓存缺失，在依赖解析阶段停止。Windows 构建和实机行为待验证。 |
| 边界 | 审核未改动任何文件；`ui/`（只读设计稿）未纳入变更范围 |

**阅读提示**：本文所有结论分两类——

- **已验证**：前端测试实跑结果，以及可从源码直接读出的事实（如某函数被调用几处、某字符串被拼进 shell）。
- **待验证**：第 7 章列出 Windows 实机和上游服务仍需确认的行为。锁定依赖的公开 API 可独立核对。

---

## 1. 审核范围与方法

- **方法**：全量阅读 Rust 6 个模块与前端 4 个文件（约 6.9k 行），逐条静态追踪调用链（前端 `invoke` → Rust 命令 → HTTP 请求 → 持久化），并与 `tauri.conf.json`、`Cargo.toml`、`capabilities/default.json`、`README.md`、`FEATURES.md` 交叉核对。
- **环境限制**：复核环境为 Linux。完整 Rust 测试受离线依赖限制，Tauri 窗口行为须在 Windows 实机复核。
- **版本口径**：第 2–3 章保留 `29893d0` 的源码行号，是**当时的诊断快照**；当前状态以第 0 节为准。
- **约束**：审核与后续整改均不改动 `ui/`（只读设计稿）。

---

## 2. 分层与状态归属

### 2.1 分层

```
WebView2（零构建静态页，withGlobalTauri: true）
  client/index.html   设计令牌 + 全部 CSS
  client/data.js      IC 图标 66 枚 / PALS / songById / hash / coverSVG
  client/net.js       FN 桥接层：invoke 封装、地址校验、字段映射、播放胶水、缓存
  client/app.js       全局 store + VIEWS[route]() 整页 innerHTML 重绘 + ACT 行为表
  client/vendor/hls.light.min.js
        │  invoke(cmd)                              │  <audio> / <img> / XHR
        ▼                                           ▼
Rust（Tauri 2：async 命令 + reqwest::blocking + spawn_blocking）
  main.rs    装配、fnmusic:// 协议（OAuth 回调）、E2E 钩子(仅 debug)
  api.rs     AppState{Mutex<Option<Session>>, Mutex<device_id>}
             probe / login / restore_session / logout / api / state_get / state_set / probe_report
  store.rs   session / device / playback / settings 四份原子写
  media.rs   fnmedia:// 代理：注入 Cookie、透传 Range
  oauth.rs   NAS 账号登录：signin URL → 拦截 code → auth-login
  tls.rs     server.pem 严格模式 + 指纹
  secret.rs  DPAPI 令牌加解密（手写 FFI + 手写 base64）
  smtc.rs    【未编译】main.rs 无 `mod smtc;`，Cargo.toml 的 windows 依赖被注释
        │
        ▼
fnOS   https://<host>:5667/music/api/v1     （认证仅认 Cookie: music-token）
        %APPDATA%\FnTune\{session,device,playback,settings}.json
```

### 2.2 状态归属

| 状态 | 归属 | 持久化 |
|---|---|---|
| 令牌 / base | Rust `AppState` + `session.json` | DPAPI 加密 |
| `device_id` | `device.json` | 明文，logout 不轮换 |
| 播放队列 / 当前曲目 / 位置 / 音量 / 模式 | 前端 `store` → `playback.json` | 1.5s 防抖 + 播放中 10s；**队列截断 200** |
| 设置（主题 / 均衡器 / 歌词偏移等） | 前端 `store.set` → `settings.json` | 500ms 防抖 |
| 曲库（SONGS/ALBUMS/ARTISTS/GENRES/PLAYLISTS） | 前端全局数组，`hydrate()` 全量灌入 | **无**，每次启动重拉 |
| 详情缓存 | `net.js` 私有 `detailCache`（Map，无 TTL） | 无；写操作后 `invalidate` |
| 歌词 | `net.js` `lyricCache` | 无 |
| 转码任务 / 心跳 | `net.js` `transcodeWork` 串行链 + `hbTimer` | 无；退出有 `quit` 兜底 |

### 2.3 值得肯定的设计

- **媒体令牌由 Rust 注入**。`fnmedia://` 代理负责认证请求，WebView2 侧永远拿不到 `music-token`。
- **转码生命周期有并发护栏**：`playbackRequest` 计数 + `transcodeWork` 串行链 + `quit` 兜底，`client/lifecycle.test.mjs` 覆盖了「暂停中的转码要退役」「切歌要作废旧 manifest 回调」等竞态——这部分工程意识明显高于项目平均水平。
- **输入校验双层落地**：`parse_base`（`api.rs`）、`validate_path`（`api.rs`）、`guid_ok`/`cover_id_ok`/`file_ok`（`media.rs`）在 Rust 侧与前端各做一遍。
- **播放恢复语义清晰**：回到上次曲目与位置但保持暂停、不自动出声、不弹窗，策略与实现一致。

---

## 3. 关键问题清单（诊断快照）

分级：**P0** = 会丢数据 / 冻界面 / 越权或命令注入；**P1** = 明确功能错误或随规模劣化；**P2** = 卫生与可维护性。

> P0 与 P1 已全部修复，原始证据见 git 历史（`3b815d8`）。此处只保留一行摘要，
> 完整诊断留在提交记录里，不再在正文重复。

### 3.1 P0（全部已修）

| # | 问题 | 修法 |
|---|---|---|
| P0-1 | 阻塞式 HTTP 跑在 UI 主线程，NAS 超时会冻结整个窗口 | 命令改 `async`，阻塞 IO 走 `spawn_blocking` |
| P0-2 | TLS 诊断把未校验的外部输入插值进 PowerShell 脚本 | 改结构化地址解析，移除动态脚本生成 |
| P0-3 | 媒体代理整包缓冲 + 复用 20s 总超时的客户端 | 独立媒体客户端 + Range 分窗 |
| P0-4 | 凭据与播放状态共用一个非原子写入的 JSON | 拆四份 `store.rs`，tmp→fsync→rename + `.bak` |
| P0-5 | 关窗时保存与转码清理缺少完成确认 | `CloseRequested` 握手 + `CLOSE_TIMEOUT` 放行 |
| P0-6 | 通用 `api` 代理是无约束的写通道 | 端点策略表（36 条），默认拒绝 + 写操作审计 |

### 3.2 P1（全部已修）

| # | 问题 | 修法 |
|---|---|---|
| P1-1 | 扫描任务触发映射错误 | 桌面任务管理已移除，功能下线 |
| P1-2 | 详情缓存永不失效 + `store.detail` 单槽 | 导出 `invalidate(kind, guid)`；改按 `kind:guid` 键 |
| P1-3 | 列表只能显示 13 行 | 窗口化渲染（±24 行 + 增量挪行） |
| P1-4 | 启动全量拉取 + 歌单预览 N+1 | 预览取前 4 首；分批并发 |
| P1-5 | `songById` 线性查找且未命中时分配数组 | `SONG_INDEX` Map |
| P1-6 | 原型脚手架仍在线上路径 | mock 数据已从生产路径移除 |
| P1-7 | 播放状态机双触发与误判转码 | `ended` 为唯一推进源；`play()` 失败按 `error.name` 分类 |
| P1-8 | OAuth 命令在 async 上下文里使用阻塞客户端 | 改 `spawn_blocking`；`addr` 始终参与解析 |

### 3.3 P2（仍开放）

8 项仍开放（P2-2 / P2-3 已于 2026-12-07 修复），逐项证据与修法见 [§5 剩余整改项](#5-剩余整改项)。

> 原 P2-4（TLS 诊断按首个冒号拆地址、IPv6 缺方括号）已修 —— `tls.rs` 现走 `parse_base` + `Url::parse`，并有 `[::1]` / `[fd00::1]` 两个回归用例。

---

## 4. 目标架构与落实情况

> 原则：保持零构建原生 JS、不引入框架与打包器；令牌永不进前端；所有 NAS 流量经 Rust。

### 4.1 Rust 侧 — 已落实

```
commands
  auth:   probe / login / restore_session / logout / oauth_start / oauth_exchange
  data:   api(method, path, …)   ← 端点级白名单表（36 条，读/写分列），写操作记 audit.log
  media:  fnmedia:// 独立客户端（无总超时）+ 定长 Range 分窗中继（4 MiB）
  local:  state_get / state_set / settings_get / settings_set   ← 纯本地，spawn_blocking
  diag:   probe_report
```

- ✅ **端点策略表**已替代前缀白名单：`/user`、`/settings`、`/sys`、`/app-center` 已移出通用通道。
- ✅ **媒体通道**已用独立客户端 + Range 分窗。⚠️ Tauri 的 `UriSchemeResponder` 一次接收完整字节体，`media.rs` 仍是 `resp.bytes()` 全量读入后再截窗 —— **内存峰值仍随文件大小线性增长**。
- ✅ **TLS** 已改为结构化地址解析，动态脚本生成已移除。

### 4.2 持久化 — 已落实

`%APPDATA%\FnTune\` 下四份文件，各自 `*.tmp` → `fsync` → `.bak` → `rename`，解析失败回退 `.bak`：

```
session.json   { base, token(DPAPI), token_encrypted, user_name, server_name }
device.json    { device_id }
playback.json  { queue, current, position, volume, mode }
settings.json  { set, theme, accent }
```

播放状态写入与凭据完全解耦；`logout` 只清会话；仅 `99999`/`120001` 触发清会话。

### 4.3 前端 — 部分落实

| 目标 | 状态 |
|---|---|
| 列表走虚拟滚动 + 服务端分页 | ✅ 表格式已做（±24 行 + 增量挪行）；**网格未做** |
| `songById` 走 Map 索引 | ✅ `SONG_INDEX` |
| 详情缓存可失效 | ✅ `invalidate(kind, guid)`；`store.detail` 改按 `kind:guid` |
| 播放单一状态机，`ended` 为唯一推进源 | ✅ |
| `net.js` 隐式全局依赖改为显式命名空间 + 契约 | ❌ **未做**（P2-10） |
| 拆分为 `client/js/{core,data,player,views}/` 多模块 | ❌ **未做**，仍是 4 个平铺文件 |
| mock 脚手架下沉到 `client/dev/` | ⚠️ 部分 —— `data.js` 仍混着 mock 与工具函数 |

---

## 5. 剩余整改项

> 原「第一批 1.1–1.10」已随 `3b815d8` 全部落地。以下只列**仍开放**的项，按优先级排序。

### 优先 — 正确性

| 项 | 内容 | 主要文件 | 完成判据 | 状态 |
|---|---|---|---|---|
| 1.1 | **合并两个 `.setup()`** —— Tauri 2 的 `Builder::setup` 是覆盖语义，第二个覆盖第一个，布局自检从未执行 | `src-tauri/src/main.rs` | 启动后 `probe.log` 出现 `LAYOUT covers=…` | ✅ 已修 |
| 1.2 | 封面兜底被 CSP 拦掉 —— 内联 `onerror` 在 `default-src 'self'` 下不执行 | `client/net.js`、`client/app.js` | 封面 404 时兜底 SVG 正常显示 | ✅ 已修 |
| 1.3 | 队列落盘不再截断 200 首 | `client/net.js` | 「播放全部」入队数千首后重启，队列完整 | ⬜ |
| 1.4 | `probe.log` 加轮转；日志不写曲目标题与用户名 | `src-tauri/src/api.rs`、`client/net.js` | 日志体积有上限 | ⬜ |

> **1.2 为什么不动 CSP**：原方案是给 CSP 加 `script-src 'unsafe-inline'`。
> 实测（Chromium）当前 CSP 下内联 `onerror` 确实被拦（`Refused to execute inline event handler`），
> 封面兜底从不执行；放宽 CSP 能修好，但会同时放开全部内联脚本。
> 改为**捕获阶段的委托 error 监听**（`error` 事件不冒泡但会经过捕获阶段），
> 同样能兜底且 CSP 不变 —— 严格 CSP 下更强。回归用例见 `client/csp.test.mjs`。

### 次优先 — 健壮性

| 项 | 内容 | 主要文件 |
|---|---|---|
| 2.1 | `login` 不跨网络 IO 持有 `device_id` 锁 | `src-tauri/src/api.rs` |
| 2.2 | `server_version` 取真实值，不写死 `"1.x"` | `src-tauri/src/api.rs` |
| 2.3 | `strict_tls` 持久化字段要么真正生效，要么删掉；明确信任模式 | `src-tauri/src/api.rs`、`store.rs` |
| 2.4 | `devtools` 与 Cargo feature 对齐 | `src-tauri/Cargo.toml` |
| 2.5 | 前端测试给 `net.js` 的隐式全局依赖加契约约束（现用 `new Function` + 手写 stub，含死代码） | `client/net.test.mjs`、`client/lifecycle.test.mjs` |
| 2.6 | `smtc.rs` 仍未编译 —— `main.rs` 无 `mod smtc;`，`Cargo.toml` 的 `windows` 依赖被注释 → **系统媒体键能力实际缺失** | `src-tauri/src/main.rs`、`Cargo.toml` |

> 2.6 与 [FEATURES.md 9.3](FEATURES.md) 是同一件事，两处各记一次，**以 FEATURES.md 为准**。

### 暂不处理

- 曲库快照缓存与离线只读降级
- `hydrate()` 拆成「首屏必需 / 后台补齐」两阶段
- 性能埋点（首屏时间、内存峰值、请求数）—— 目前无基线，需先加埋点再谈优化
- 原生 SMTC —— 与 `windows` crate 版本并存有关，见 [FEATURES.md 9.3](FEATURES.md)
- 功能缺口（频谱 / 均衡器 / 托盘 / 自动更新等）—— 见 [FEATURES.md](FEATURES.md)

---

## 6. 测试与验收口径

**测试基线**（2026-12-07 复核）：前端 48 项通过（`node --test client/*.test.mjs`），Rust 29 处 `#[test]`。明细见 [FEATURES.md 第十一节](FEATURES.md)。

**手动验收（实机，Windows）** —— 以下仍是有效口径，对应第 5 章的开放项：

1. 断网 / 拔网线时点任意列表：窗口可拖动、可最小化、可关闭。
2. 播放 40MB+ FLAC：能起播，任务管理器内存无整包尖峰。
3. 在写入期间强制终止进程并重启，确认恢复至最近一次成功落盘的状态。
4. 退出登录 → 重新登录：device_id 未变、队列与进度仍在。
5. 在模拟服务上验证授权端点正常工作，未登记的端点被拒绝。
6. 歌单加歌 → 重开歌单：新曲目立即可见。
7. 播完一首：只前进一首。
8. 正常关闭窗口后重启，确认位置误差 ≤1 秒且没有残留转码任务。单独验证超时放行和未完成项记录。
9. 封面 404 时兜底 SVG 正常显示（✅ 已有 Chromium 回归用例：`client/csp.test.mjs`）。
10. 启动后 `probe.log` 出现 `LAYOUT covers=…`（验证 `setup` 已合并；需 Windows 实机）。

---

## 7. 风险与未验证项

以下区分待实机确认的行为、已核对的依赖约束和历史问题。

1. **Rust 构建与测试**：复核环境有 Cargo 和 Rustc，离线依赖解析缺少 `md5`。Windows 实机验证按第 6 章准备。
2. **Tauri 2 同步命令是否确在主线程执行**（P0-1）：依据官方文档「不带 `async` 的命令在主线程执行」，需以「断网时窗口是否冻结」实测确认。
3. ~~**两次 `.setup()` 是否后者覆盖前者**（P2-2）~~ —— **已确认会覆盖并已修**。Tauri 2.13 的 `Builder::setup` 实现是 `self.setup = Box::new(setup)`（`tauri-2.13.0/src/app.rs:1928`），只保留最后一个；`main.rs` 原先的布局自检 `setup` 因此从未执行，现已合并为单个 `setup`。
4. **reqwest 阻塞客户端在 async 上下文析构是否 panic**（P1-8）：需实测 `oauth_start` / `oauth_exchange` 在无会话分支的表现。
5. **媒体响应边界**（P0-3）：锁定的 Tauri API 接收完整字节体。Windows 上的 Range 分窗与播放兼容性待确认。
6. ~~**CSP 是否拦截内联 `onerror`**（P2-3）~~ —— **已实测确认会被拦**（Chromium），并已改用捕获阶段的委托 error 监听绕开。
7. ~~**扫描端点**（P1-1）~~ —— 桌面任务管理已移除，不再适用。
8. **`/search/suggest` 是否存在**（`net.js:211`）：未验证端点，失败时被 `.catch(() => null)` 静默吞掉。

**风险与取舍**（前三条已落地，保留决策背景）：

- **端点策略表**：需枚举所有在用端点，遗漏会造成功能回归。建议实施时先从 `client/net.js` 与 `app.js` 提取全部 `GET`/`POST` 调用点生成清单，再逐条建表，并保留一个仅在 debug 构建生效的「宽松模式」用于排查。
- **持久化拆分**：需一次性迁移旧 `store.json`（含 `token_encrypted` 兼容），迁移失败必须保留原文件而非静默丢弃。
- **异步化改造**：会改变命令的并发语义。需确认 `state_set` 与 `logout` 的先后顺序不会产生「退出后又被写入播放状态」的竞态——建议 Rust 侧对 store 写入加序号 / 会话代际校验。

---

## 附：一句话结论

原报告提出的 P0/P1 全部已修。`setup()` 覆盖与封面兜底被 CSP 拦掉这两项也已修（2026-12-07）。仍需处理的是：队列落盘截断、`probe.log` 无轮转，以及 §5 的健壮性项。详见第 0 节与第 5 章。
