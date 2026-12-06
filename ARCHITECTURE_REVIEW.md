# FnTune 架构审核报告

> 架构层面的走查结论 + 整改建议。**本报告只做诊断，不含已实施的改动**；文中所有「建议」「若日后整改」均为待决策提案，不代表已决定实施。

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

## 1. 审核范围、方法与环境限制

- **方法**：全量阅读 Rust 6 个模块与前端 4 个文件（约 6.9k 行），逐条静态追踪调用链（前端 `invoke` → Rust 命令 → HTTP 请求 → 持久化），并与 `tauri.conf.json`、`Cargo.toml`、`capabilities/default.json`、`README.md`、`FEATURES.md` 交叉核对。
- **环境限制**：复核环境为 Linux。完整 Rust 测试受离线依赖限制，Tauri 窗口行为须在 Windows 实机复核。
- **版本口径**：第 2–3 章保留 `29893d0` 的源码行号。后续修复在对应条目标注。第 4–6 章面向 `5732643`。
- **约束**：审核与后续整改均不改动 `ui/`（只读设计稿）。

---

## 2. 现状架构（as-is）

### 2.1 分层与数据流

```
WebView2（零构建静态页，withGlobalTauri: true）
  client/index.html   设计令牌 + 全部 CSS
  client/data.js      IC 图标 66 枚 / PALS / mock 兜底目录 / songById / hash / coverSVG
  client/net.js       FN 桥接层：invoke 封装、地址校验、字段映射、播放胶水、缓存
  client/app.js       全局 store + VIEWS[route]() 整页 innerHTML 重绘 + ACT 行为表
  client/vendor/hls.light.min.js
        │  invoke(cmd)                              │  <audio> / <img> / XHR
        ▼                                           ▼
Rust（Tauri 2：同步命令 + reqwest::blocking）
  main.rs    装配、两个 .setup()、fnmusic:// 协议（OAuth 回调）、E2E 钩子(仅 debug)
  api.rs     AppState{Mutex<Option<Session>>, Mutex<device_id>}
             probe / login / restore_session / logout / api / state_get / state_set / probe_report
  media.rs   fnmedia:// 代理：注入 Cookie、透传 Range、整包缓冲
  oauth.rs   NAS 账号登录：signin URL → 拦截 code → auth-login
  tls.rs     server.pem 严格模式 + PowerShell 取证书指纹
  secret.rs  DPAPI 令牌加解密（手写 FFI + 手写 base64）
  smtc.rs    【未编译】main.rs 无 `mod smtc;`，Cargo.toml 的 windows 依赖被注释
        │
        ▼
fnOS   https://<host>:5667/music/api/v1     （认证仅认 Cookie: music-token）
        %APPDATA%\FnTune\store.json   {base, token(DPAPI), device_id, playback, ...}
```

### 2.2 状态归属

| 状态 | 归属 | 持久化 | 备注 |
|---|---|---|---|
| 令牌 / base / device_id | Rust `AppState` + `store.json` | Windows 下尝试用 DPAPI 加密 | 基线回写存在加密标志缺陷，见 P0-4 |
| 播放队列 / 当前曲目 / 位置 / 音量 / 模式 | 前端 `store`，经 `state_set` 落盘 | 1.5s 防抖 + 播放中 10s | 队列截断 200 |
| 曲库（SONGS/ALBUMS/ARTISTS/GENRES/PLAYLISTS） | 前端全局数组，`hydrate()` 全量灌入 | **无** | 每次启动重拉 |
| 详情缓存 | `net.js` 私有 `detailCache`（Promise Map，无 TTL）+ `app.js` 单槽 `store.detail[kind]` | 无 | 写操作后不失效 |
| 歌词 | `net.js` `lyricCache` | 无 | |
| 设置（主题 / 均衡器 / 歌词偏移等 `store.set`） | 前端内存 | **无** | 重启即失 |
| 转码任务 / 心跳 | `net.js` `transcodeWork` 串行链 + `hbTimer` | 无 | 退出不保证 quit |

### 2.3 值得肯定的设计

- **媒体令牌由 Rust 注入**。`fnmedia://` 代理负责认证请求。基线 OAuth IPC 响应仍含 `userToken`，`5732643` 已将响应收窄为地址和展示字段。
- **转码生命周期有并发护栏**：`playbackRequest` 计数 + `transcodeWork` 串行链 + `quit` 兜底，`client/lifecycle.test.mjs` 以 4 个用例覆盖了「暂停中的转码要退役」「切歌要作废旧 manifest 回调」等竞态——这部分工程意识明显高于项目平均水平。
- **输入校验双层落地**：`parse_base`（`api.rs:134`）、`validate_path`（`api.rs:417`）、`guid_ok`/`cover_id_ok`/`file_ok`（`media.rs:27-43`）在 Rust 侧与前端各做一遍。
- **播放恢复语义清晰**：回到上次曲目与位置但保持暂停、不自动出声、不弹窗，策略与实现一致。

---

## 3. 关键问题清单

分级：**P0** = 会丢数据 / 冻界面 / 越权或命令注入；**P1** = 明确功能错误或随规模劣化；**P2** = 卫生与可维护性。

### 3.1 P0

#### P0-1 阻塞式 HTTP 跑在 UI 主线程

- **证据**：`api.rs:260 probe`、`api.rs:282 login`、`api.rs:361 restore_session`、`api.rs:406 logout`、`api.rs:427 api`、`api.rs:531 state_get`、`api.rs:536 state_set`、`tls.rs:100 tls_info`、`tls.rs:111 tls_fingerprint` 均为 `#[tauri::command] fn`（非 `async`，未标 `#[tauri::command(async)]`），内部使用 `reqwest::blocking`（`api.rs:19`、`api.rs:179`）。
- **影响**：按 Tauri 2 文档，不带 `async` 的命令在主线程执行（**需实机确认**，见 7.2）。一旦成立，任一 NAS 请求超时（客户端总超时 20s，`api.rs:181`）都会**冻结整个窗口**，包括播放控制与进度条。`api` 是所有列表、详情、搜索的通道，弱网下界面会持续卡死。`tls_info` 更在主线程同步拉起 `powershell` 子进程（`tls.rs:58`）。
- **建议修法**：命令改为 `#[tauri::command(async)]`（或 `async fn` + reqwest 异步客户端）；`state_set`/`probe_report` 这类纯本地 IO 走 `spawn_blocking` 或保持同步但保证微秒级。**注意**：`AppState` 内的 `Mutex` 不得跨 `.await` 持有。

#### P0-2 TLS 诊断将外部输入传入脚本生成

- **证据**：`tls.rs:101 fn tls_info(base: String)`、`tls.rs:112 fn tls_fingerprint(base: String)` 直接接收前端字符串，**未过 `api::parse_base`**；`tls.rs:43` 把 host 插值进 PowerShell 单引号字符串 `$h = '{h}'`；`tls.rs:58-66` 以 `-ExecutionPolicy Bypass -File` 执行临时脚本。
- **影响**：未经验证的输入进入 PowerShell 脚本生成，存在命令注入风险。另需审查临时脚本的创建、文件权限和清理。
- **建议修法**：移除动态脚本生成，使用 TLS 库读取证书。过渡期间通过结构化 URL 解析校验主机和端口，把值作为独立参数传入固定脚本，并安全创建临时文件。

#### P0-3 媒体代理整包缓冲 + 复用 20s 总超时的客户端

- **证据**：`media.rs:152 resp.bytes()` → `media.rs:171 body.to_vec()`，整段响应体先读进内存再返回；`media.rs:21 proxy()` 使用 `state.session()` 里的客户端，该客户端在 `api.rs:181` 设了 `.timeout(20s)`（reqwest 的 `timeout` 是**整请求**超时，含 body 读取）；`media.rs:19` 每个请求 `std::thread::spawn`。
- **影响**：
  - 播放 40MB 级 FLAC 时每次 Range 请求都要整段缓冲，内存尖峰且无法边下边播；
  - 慢链路或大文件会在 20s 被中断，用户侧表现为「该曲目暂时无法播放」（`net.js:605`）；
  - 并发请求（封面 + 音频 + HLS 分片）无上限地起线程。
- **建议修法**：使用独立媒体客户端和有界并发。Tauri 2.13.0 的 `UriSchemeResponder` 需要完整字节响应。固定窗口 Range 方案须在 Windows 验证请求语义和播放行为，流式转发需另选传输接口。

#### P0-4 凭据与播放状态共用一个非原子写入的 JSON

- **证据**：`api.rs:87-97 save_persist` 用 `fs::write` 直接覆盖。基线 `load_persist` 解密后未重置标志，回写会跳过重新加密，留下标记错误的明文令牌。`8dc3fbe` 已修正标志，非原子覆盖仍存在。
- **影响**：
  - 播放中定期读写整个文件。覆盖中断可能同时损坏会话和播放状态。
  - `state_set`（前端防抖）与 `login`/`logout` 之间无文件锁，可能互相覆盖；
  - DPAPI 解密失败（如换了 Windows 用户）时 `update_playback` 静默 return（`api.rs:121-123`），播放状态**永久停止落盘**且无任何提示；
  - `clear_persist` 会删除磁盘上的会话、`device_id` 和 `playback`。同一进程仍可能复用内存中的 `device_id`，重启后无法从已删除的文件恢复。
  - `api.rs:383-387`：token 校验返回**任意非 0 码**都清库登出，服务端瞬时错误（如 `100001`）会造成误登出。
- **建议修法**：拆分为 `session.json`（凭据）、`playback.json`（播放状态）、`device.json`（device_id），各自原子写（写 `*.tmp` → fsync → rename）并保留 `.bak` 回退；播放状态写入**绝不触碰**令牌；`logout` 只清会话文件；仅在 `99999`/`120001` 时清会话。迁移旧 `store.json` 失败时必须保留原文件而非静默丢弃。

#### P0-5 关窗时保存与转码清理缺少完成确认

- **证据**：`app.js:1404-1409 __winCtl('close')` 只做 `FN.pauseReal()` 然后 `w.close()`；唯一的落盘尝试是 `app.js:1497 beforeunload`（WebView2 关闭窗口时不保证触发）；Rust 侧无 `on_window_event(CloseRequested)` 处理；`pauseReal → stopTranscode → quitTranscode`（`net.js:667-677`）是即发即弃。
- **影响**：关窗会尝试保存和清理。调用完成缺少确认，最近一次防抖窗口内的位置及转码清理结果可能丢失。
- **建议修法**：Rust 侧注册 `on_window_event`，在 `CloseRequested` 时通知前端 flush（或由 Rust 直接保存最后已知状态）并在超时后放行；前端 `close` 分支先 `await FN.savePlayback()` 再 `await FN.pauseReal()`。

#### P0-6 通用 `api` 代理是无约束的写通道

- **证据**：`api.rs:10-14 ALLOWED_PREFIXES` 是**前缀**白名单，含 `/user`、`/settings`、`/sys`、`/app-center`；`api.rs:427-469` 对任意 POST body 放行，仅支持 GET/POST，无端点级策略、无审计日志、无频率限制。`api.rs:437` 直接拼接 `path`，而 `validate_path`（`api.rs:417-425`）不拒绝 `?`/`&`/`#`，可通过 path 注入查询参数。
- **影响**：前缀级策略把一组上游接口暴露给 WebView，扩大了信任边界。具体操作能否成功取决于服务端实现和账号权限。
- **建议修法**：改为**端点级白名单**（显式的 `(method, path, 是否写, 权限)` 表），把 `/user`、`/settings`、`/sys`、`/app-center` 从通用通道移出改由专用命令封装；`validate_path` 拒绝 `?`/`#`/`//`；写操作记脱敏审计日志。

### 3.2 P1

#### P1-1 扫描任务触发映射错误（历史）

`b826cd1` 已移除桌面任务管理和触发入口。以下仅记录原始基线。

- **证据**：`net.js:295-299 triggerTask` 使用 `/shared-library/scan-all`、`/shared-library/reconnect`，而 `api.rs:10-14` **没有 `/shared-library`** → 必然返回「路径不在白名单」，前端仅 `reportErr`（`net.js:306`），用户看到「已加入队列」但任务永不出现。
- **同时**：`app.js:1194-1198` 中 `scan`→`scan`，而 `rescrape`/`retag`/`reindex`/`lyricsdl` **全部**映射到 `scrape`→`/search/index/rebuild`——「校正元数据」「下载歌词」实际触发的是重建索引。
- **归档**：从当前整改和验收清单移除此项。若日后恢复功能，再确认各服务端动作的接口契约。

#### P1-2 详情缓存永不失效 + `store.detail` 单槽

- **证据**：`net.js:312-324 detailCache` 为私有 Promise Map，失败结果会移除，成功结果无 TTL、无写操作失效入口，也未导出；`app.js:941-951 loadDetail` 写入单槽 `store.detail[kind]`；写操作 `app.js:1157 delpl-do`、`app.js:1175 addplto`、`app.js:1303 newpl`、`app.js:1318 renamepl` 均不失效任何缓存。
- **影响**：加歌后重新打开歌单仍是旧曲目（直到重启）；`idsOf('al:'|'ar:'|'plg:'|'gen:')`（`app.js:1004-1007`）取的是「最后一次打开的详情」而非参数指定的那个，跨页面操作会串数据。
- **建议修法**：`detailCache` 导出 `invalidate(kind, guid?)` 并在每个写操作后调用；`store.detail` 改为按 `kind:guid` 键存；`idsOf` 按参数 guid 取值。

#### P1-3 列表只能显示 13 行（功能与文档不符）

- **证据**：`app.js:216 libRows().slice(0, 13)`、`app.js:231 list.slice(0, 12)`，其余视图同样硬编码截断；全项目无分页、无虚拟列表、无「加载更多」。
- **影响**：`README.md:20` 宣称「曲库列表 ✅ 2453 曲目 / 817 专辑 / 1142 歌手」，实际 UI 只能看到前 13 首 / 12 张专辑。这是**用户可感知的最严重功能缺口**。
- **建议修法**（方向已定）：零构建原生实现「服务端分页 + 虚拟列表」——只渲染视口内行，滚动时按需取页；保留现有行模板与设计令牌。

#### P1-4 启动全量拉取 + 歌单预览 N+1

- **证据**：`net.js:510-521 fetchPaged` 顺序翻页（size=200，上限 500 页）；`net.js:535-544 hydrate` 并行拉 tracks/albums/artists/genres/favs/history/playlists 全量；`net.js:337-344 playlistPreviews` 对前 24 个歌单**串行**调用 `playlistDetail`，而 `playlistDetail`（`net.js:361-369`）会 `fetchPaged` 拉完该歌单**全部**曲目，只为取 4 首做四宫格封面；`net.js:353` 歌手详情另拉 `/album/list` size=200 再在客户端过滤（`net.js:356`）。
- **影响**：首屏耗时与曲库规模线性相关（2453 首 ≈ 13 次顺序请求 + 24 个歌单全量曲目）；内存常驻全量对象；无磁盘缓存——`net.js:763` 注释自认「Add an on-disk cache if offline browsing is needed」。
- **与离线策略矛盾**：`api.rs:389-400 restore_session` 在网络不通时仍返回 `ok + offline`，但随后 `hydrate()` 必然失败 → `libraryStatus='unavailable'`，**离线打开等于不可用**。
- **建议修法**：列表按页懒加载（配合 P1-3）；歌单预览只取前 4 首（`size=4`）；歌手专辑走服务端过滤；引入曲库快照缓存（版本号 + 增量）以支撑离线只读浏览。

#### P1-5 `songById` 线性查找且未命中时分配数组

- **证据**：`data.js:198 const songById = id => SONGS.find(...) || Object.values(ALBUM_TRACKS).flat().find(...)`。
- **影响**：每行渲染、每次 `idsOf` 过滤、队列恢复（最多 200 次）、`rebuildDerived`（`net.js:522-534`）都会调用；未命中路径每次新建一个 800+ 元素数组。2453 首规模下多处退化为 O(n²)。
- **建议修法**：`refill()`（`net.js:509`）时同步维护 `Map<id, song>`，`songById` 走 Map；彻底移除 `ALBUM_TRACKS` 回退（见 P1-6）。

#### P1-6 原型脚手架仍在线上路径

- **证据**：
  - `app.js:7 UNSCRAPED`（mock id 集合）用于「未刮削」计数与过滤（`app.js:150`、`app.js:215`）→ 真实数据下恒为 7 且筛不出内容；
  - `app.js:243` 专辑详情在数据到达前回退到 `ALBUM_TRACKS[a.id] || ALBUM_TRACKS.a1` → 真实专辑会先显示 mock 曲目；
  - `app.js:1010 GENRE_MAP` 为 mock 映射；
  - `app.js:1520 S0` 原型 hash 路由（含 `a1`/`p1` mock id）仍在生产代码；
  - 基线保留 mock 初始播放状态、任务列表与连接方式预设。`b826cd1` 移除任务列表，`5732643` 移除连接方式预设。
  - `store.set`（主题 / 均衡器 / 歌词偏移等）**从不落盘**；
  - `data.js` 的 66 枚图标与 mock 目录随生产包一同发布。
- **影响**：边缘状态下用户会看到假数据；每个 ACT 都有 `FN.hasTauri` 双分支，测试面翻倍；「未刮削」等筛选实为装饰。
- **建议修法**：mock 数据与原型路由下沉到 `client/dev/`（仅原型/离线演示加载），生产入口不再引用；`UNSCRAPED`/`GENRE_MAP`/`ALBUM_TRACKS` 从生产路径删除；`store.set` 接入本地持久化。

#### P1-7 播放状态机双触发与误判转码

- **证据**：`net.js:604` 的 audio `ended` → `next(true)` 与 `app.js:1467` 每秒 `if (store.pos >= s.d) { next(true) }` 两条路径都能推进队列；`store.pos` 由 `net.js:737 tickReal()` 从 `audio.currentTime` 同步，存在陈旧值；`net.js:727-729` 把 `a.play()` 的**任何** rejection（含自动播放策略 `NotAllowedError`）都当作「需要转码」→ 对本可正常播放的曲目发起服务端转码；`net.js:836` `restorePlayback` 对不支持的格式也直接 `a.src=...; a.load()` 预载。
- **影响**：播完一首可能跳两首；自动播放被拒时会白白消耗一次服务端转码。
- **建议修法**：`ended` 作为唯一自动推进源，1s ticker 只做 UI 同步并作去重兜底；`play()` 失败按 `error.name` 分类，仅不支持格式/媒体错误才走转码；`restorePlayback` 对 `playable(s)===false` 的曲目只恢复元数据不预载。

#### P1-8 OAuth 命令在 async 上下文里使用阻塞客户端

- **证据**：`oauth.rs:40 pub async fn oauth_start`、`oauth.rs:124 pub async fn oauth_exchange` 为 async 命令，内部用 `reqwest::blocking`（`oauth.rs:58-63`、`oauth.rs:158-164`），并在 async 上下文中**创建并丢弃**阻塞客户端（`oauth.rs:51` → `api.rs:485`；`oauth.rs:179` → `api.rs:501`）。
- **影响**：阻塞 tokio worker 线程；reqwest 阻塞客户端在异步上下文中析构有 panic 风险（**需实机确认**，见 7.4）。此外 `oauth_start`/`oauth_exchange` 在已有会话时**忽略传入的 `addr`**（`oauth.rs:47`、`oauth.rs:132`），换服务器登录会用旧 base；OAuth 流程无 `state` 参数、无 PKCE。
- **建议修法**：统一改异步客户端；`addr` 始终参与解析（与当前会话 base 不一致时报错或以 addr 为准）；补 `state` 校验。

### 3.3 P2（卫生与可维护性）

| # | 问题 | 证据 |
|---|---|---|
| P2-1 | `smtc.rs` 完全未编译（`main.rs:3-7` 无 `mod smtc;`，`Cargo.toml` 的 windows 依赖被注释）；`client/net.js:432-475` 用 `navigator.mediaSession` 顶上，而 `README.md:154` 自述 WebView2 不映射 SMTC → **系统媒体键能力实际缺失** | `main.rs:3-7`、`Cargo.toml`、`net.js:432`、`README.md:154` |
| P2-2 | 两次 `.setup()` 的覆盖语义需核对锁定版本。`include_str!` 只列出三个前端文件，但 `build.rs` 同时启用 `tauri_build` codegen，资源变更是否漏触发构建需做增量构建验证 | `main.rs:118-174`、`src-tauri/build.rs:1-14` |
| P2-3 | CSP `default-src 'self'`（`tauri.conf.json`）未给脚本 `unsafe-inline`，但 `net.js:130` 生成的封面 `<img onerror="...">` 是内联事件属性 → 封面兜底可能被 CSP 拦掉（**需实机确认**，见 7.6）；`app.js` 另有 2 处内联处理器 | `tauri.conf.json`、`net.js:130` |
| P2-4 | 基线的 IPv6 URL 缺方括号。`5732643` 已修正 JS 和 Rust 的基址生成及测试，TLS 诊断仍按首个冒号拆分地址 | `tls.rs:118` |
| P2-5 | 配置启用了 `devtools`，Cargo 未显式开启 Tauri 的 `devtools` feature。发布包可用性需以实际构建验证 | `tauri.conf.json:21`、`Cargo.toml:10` |
| P2-6 | `strict_tls` 字段被持久化却从未被读（`api.rs:49`、`api.rs:334`、`api.rs:517`），实际严格模式只看 `server.pem` 是否存在（`tls.rs:27`）；默认 `danger_accept_invalid_certs(true)`（`api.rs:192`、`api.rs:196`）→ 局域网 MITM 可拿到 Cookie 里的 token | `api.rs:49`、`api.rs:192`、`tls.rs:27` |
| P2-7 | `login` 全程持有 `device_id` 互斥锁（`api.rs:294` 的 guard 活到函数结束），期间做网络 IO 与写盘 | `api.rs:294-305` |
| P2-8 | `login` 返回的 `server_version` 硬编码 `"1.x"`（`api.rs:346`），尽管 `api.rs:323` 已请求了 `sys/config` | `api.rs:323-346` |
| P2-9 | `probe_report`（`api.rs:472`）追加写 `probe.log` 无轮转；`api.rs:284` 打印用户名；`net.js:844` 把曲目标题写进日志 | `api.rs:472`、`api.rs:284`、`net.js:844` |
| P2-10 | 前端测试用 `new Function` + 手写 stub 加载 `net.js`（`net.test.mjs:10-24`），含死代码（必失败的 `data:` import、未导出的 `qualityOf` 桩）；`net.js` 对 `store/SONGS/PALS/hash/songById/rerender/dispatch/toast/next/MODES` 的隐式全局依赖无任何契约约束，新增一个引用就会让测试崩 | `net.test.mjs`、`net.js` |
| P2-11 | 文档漂移：`README.md:146-158`「已知限制」称 DSD 不能播 / 歌词不滚动 / OAuth 未接 / 令牌明文存储，与代码（`net.js` HLS、`secret.rs` DPAPI、`oauth.rs`）及 `README.md:15-33`「现状」表相互矛盾；`FEATURES.md` 记 27 项已实现 | `README.md:146-158`、`README.md:15-33` |
| P2-12 | `savePlayback` 队列截断到 200（`net.js:176`），而「播放全部」可把数千首入队 → 恢复时静默丢尾 | `net.js:176` |

---

## 4. 建议的目标架构

> 以下为**建议**，非既成事实，也未实施。原则：保持零构建原生 JS、不引入框架与打包器；令牌永不进前端；所有 NAS 流量经 Rust。

### 4.1 Rust 侧：异步命令 + 端点策略 + 媒体独立通道

```
commands（全部 async；AppState 的锁不跨 .await）
  auth:   probe / login / restore_session / logout / oauth_start / oauth_exchange
  data:   api(method, path, …)   ← 端点级白名单表（读/写分列），写操作审计
  media:  fnmedia:// 独立客户端（无总超时）+ 流式或定长 Range 分窗中继
  local:  state_get / state_set / settings_get / settings_set   ← 纯本地，spawn_blocking
  diag:   probe_report（带轮转）
```

- **端点策略表替代前缀白名单**：每项含 method、path、是否写、是否需要 admin；`/user`、`/settings`、`/sys`、`/app-center` 从通用通道移出（`sys/config` 这类只读端点单独列）。
- **媒体通道**：采用独立客户端、连接与读超时及有界并发。锁定版本的 [Tauri responder](https://docs.rs/tauri/2.13.0/tauri/struct.UriSchemeResponder.html#method.respond) 一次接收完整字节体。保留协议时评估有界 Range 响应并验证无 Range、上游返回 200 或 206、起播及拖动。
- **TLS**：显式区分信任模式。诊断入口使用结构化地址解析，以 TLS 库替代动态脚本生成。

### 4.2 持久化：分离状态并原子写入

```
%APPDATA%\FnTune\
  session.json   { version, base, token(DPAPI), token_encrypted, user_name, server_name }
  device.json    { version, device_id }
  playback.json  { version, queue, current, position, volume, mode }
  settings.json  { version, theme, accent, lrcOffset, lrcSize, lrcTr, … }   ← 新增
```

- 每个文件：写 `*.tmp` → `fsync` → `rename`，写前保留 `.bak`；解析失败回退 `.bak` 并上报。
- 播放状态写入与凭据完全解耦（不再每次 DPAPI 往返）；`logout` 只删 `session.json`；仅 `99999`/`120001` 触发清会话。
- `device_id` 独立成文件，logout / 换服务器不再轮换。

### 4.3 前端：零构建模块化 + 分页/虚拟列表

```
client/
  index.html            设计令牌 + CSS（保持）
  js/
    core/   dom.js  events.js  store.js  format.js  icons.js
    data/   api.js（invoke 封装 + 端点常量）  mappers.js  cache.js（可失效）  paging.js
    player/ player.js（单一状态机）  transcode.js  lyrics.js  mediasession.js
    views/  *.js（每屏一个 render 函数，沿用现有 HTML 模板）
    main.js（路由 + 启动）
  dev/     mock-data.js  prototype-routes.js     ← 仅原型/离线演示加载
  vendor/  hls.light.min.js
```

- 保持 `VIEWS[route]()` + `innerHTML` 的写法，但：每屏一个模块、列表走虚拟滚动 + 服务端分页（只渲染视口行）、渲染前用 Map 索引（消除 `songById` 线性查找）。
- `net.js` 当前的隐式全局依赖改为显式命名空间（`window.FN.*` 分层），并声明跨模块契约，供测试 stub 使用。
- 缓存：`cache.js` 提供 `get/set/invalidate(kind, guid)`，所有写操作后调用；`store.detail` 改为按 `kind:guid` 键。
- 播放：单一状态机（`player.js`），`ended` 为唯一自动推进源；`play()` 失败按 `error.name` 分类。

---

## 5. 建议的分批整改顺序

> 以下为**建议**，本次未执行任何一步。保留「主要文件」与「完成判据」，便于日后直接落地。

### 第一批 — 正确性与安全（建议优先）

目标：消除「丢数据 / 冻界面 / 越权 / 注入」，不改 UI 视觉，不加新功能。

| 步骤 | 内容 | 主要文件 | 完成判据 |
|---|---|---|---|
| 1.1 | HTTP 使用异步客户端。保留的阻塞操作通过 `spawn_blocking` 执行，覆盖阻塞客户端的构建、使用与释放。锁不跨 `.await` | `src-tauri/src/api.rs`、`tls.rs`、`oauth.rs` | NAS 不可达时窗口仍可拖动、最小化、关闭 |
| 1.2 | 通过结构化地址解析和固定参数传递收紧 TLS 诊断输入，逐步移除脚本依赖 | `src-tauri/src/tls.rs` | 格式不合法的地址在诊断入口返回校验错误 |
| 1.3 | 媒体通道：独立客户端（去总超时）+ 有界缓冲（流式或定长 Range 分窗）+ 有界并发 | `src-tauri/src/media.rs`、`api.rs` | 大文件（>40MB）在 20s 以上仍能起播；内存峰值不随文件大小线性增长 |
| 1.4 | 持久化拆分与原子写：`session.json`/`device.json`/`playback.json` 三分离 + tmp/fsync/rename + `.bak` 回退；`logout` 只清会话；仅 `99999`/`120001` 清会话；播放状态写入不触碰令牌 | `src-tauri/src/api.rs`（建议新增 `store.rs`） | 写入中途 kill 进程后重启仍能恢复会话与播放状态；logout 后 device_id 与队列保留 |
| 1.5 | 使用显式端点策略表。列出当前在用端点，默认拒绝未登记端点 | `src-tauri/src/api.rs` | 在模拟服务上验证现有读写操作和默认拒绝策略 |
| 1.6 | 所有正常关窗入口共用关闭握手，等待落盘和转码清理确认。超时记录未完成项后放行 | `src-tauri/src/main.rs`、`client/app.js` | 按第 6 章验证正常关闭及超时路径 |
| 1.7 | 缓存失效：`detailCache` 导出 `invalidate`，四个歌单写操作后失效；`store.detail` 改按 `kind:guid`；`idsOf` 按参数取详情 | `client/net.js`、`client/app.js` | 加歌后重开歌单立即看到新曲目；跨页面 `idsOf` 不串数据 |
| 1.8 | 真实播放由 `ended` 推进队列，ticker 只更新显示。分类处理 `play()` 失败 | `client/net.js`、`client/app.js` | 播完一首只前进一首，自动播放被拒时不发起转码 |
| 1.9 | 核对两个 `setup()`、增量构建和 release DevTools 行为。修复 TLS 诊断的 IPv6 解析 | `src-tauri/src/main.rs`、`src-tauri/src/tls.rs`、`src-tauri/tauri.conf.json` | 改动资产后构建包含新资源，IPv6 诊断得到正确主机和端口 |
| 1.10 | 文档对齐：README「已知限制」与「现状」表统一；FEATURES.md 标注 P0/P1 修复状态 | `README.md`、`FEATURES.md` | 文档与代码无相互矛盾条目 |

### 第二批 — 性能与规模（建议，仅登记）

- 列表分页 + 虚拟列表（配合 P1-3）；歌单预览只取 4 首；歌手专辑走服务端过滤。
- 曲库快照缓存（版本号 + 增量）与离线只读降级路径。
- `songById` 走 Map 索引；`hydrate()` 拆分为「首屏必需」与「后台补齐」两阶段。
- mock 脚手架下沉到 `client/dev/`，生产入口不再引用（P1-6）。
- 测量口径：首屏时间、内存峰值、请求数——当前无任何性能基线，需先加埋点。

### 第三批 — 功能缺口（建议，仅登记）

- 文件夹页、收藏页专辑 tab、频谱 / 均衡器 / 响度、歌词翻译行（`FEATURES.md` 已列）。
- 系统媒体控制（SMTC）：按当前锁定的 `windows 0.62.2` 评估绑定，并用 Windows 构建和实机确认。
- 设置项持久化（`settings.json`）、托盘、代码签名、TOFU 证书固定。

---

## 6. 建议的测试与验收口径

以下列出已运行的前端基线和后续整改的验收建议。

**测试基线**。`29893d0` 前端 14 项通过，Rust 有 13 处 `#[test]`。`5732643` 前端 17 项通过，Rust 有 14 处 `#[test]`。Rust 数字为源码声明数，部分测试受平台条件限制。

**第一批建议新增/修改的测试**：

- Windows 验证前准备 Rust MSVC、Visual Studio C++ 工具链及 SDK、WebView2 和 Tauri v2 CLI。进入 `src-tauri` 后执行 `cargo test` 和 `cargo tauri dev`。
  - `store.rs`：原子写、备份回退和三份状态互不影响。分别覆盖显式退出、会话失效码 `99999` / `120001`、非会话错误 `100001`。
  - `api.rs`：在模拟服务上验证现存端点和默认拒绝策略，保留现有 IPv6 基址回归用例。
  - `tls.rs`：格式不合法的输入返回校验错误，IPv6 地址能正确提取主机和端口。
  - `media.rs`：Range 透传、分窗边界、401 / 502 分支。
- 前端（`node --test`）：
  - `net.test.mjs`：保留现有 IPv6 用例，补 `invalidate` 后重新拉取的用例。
  - 新增 `store.test.mjs`（持久化语义）与 `player.test.mjs`（`ended` 唯一推进、`play()` 失败分类）。
  - 保持 `5732643` 全部 17 项前端用例通过。
- 手动验收（实机，Windows）：
  1. 断网 / 拔网线时点任意列表：窗口可拖动、可最小化、可关闭（验证 1.1）。
  2. 播放 40MB+ FLAC：能起播，任务管理器内存无整包尖峰（验证 1.3）。
  3. 在写入期间强制终止进程并重启，确认恢复至最近一次成功落盘的状态（验证 1.4）。
  4. 退出登录 → 重新登录：device_id 未变、队列与进度仍在（验证 1.4）。
  5. 在模拟服务上验证授权端点正常工作，未登记的端点被拒绝（验证 1.5）。
  6. 歌单加歌 → 重开歌单：新曲目立即可见（验证 1.7）。
  7. 播完一首：只前进一首（验证 1.8）。
  8. 正常关闭窗口后重启，确认位置误差 ≤1 秒且没有残留转码任务。单独验证超时放行和未完成项记录（验证 1.6）。

---

## 7. 风险与未验证项

以下区分待实机确认的行为、已核对的依赖约束和历史问题。

1. **Rust 构建与测试**：复核环境有 Cargo 和 Rustc，离线依赖解析缺少 `md5`。Windows 实机验证按第 6 章准备。
2. **Tauri 2 同步命令是否确在主线程执行**（P0-1）：依据官方文档「不带 `async` 的命令在主线程执行」，需以「断网时窗口是否冻结」实测确认。
3. **两次 `.setup()` 是否后者覆盖前者**（P2-2）：基于 `Builder::setup(self, f) -> Self` 只保存单个闭包的实现推断，需读 tauri 源码或实测确认（影响 P2-2 的修法）。
4. **reqwest 阻塞客户端在 async 上下文析构是否 panic**（P1-8）：需实测 `oauth_start` / `oauth_exchange` 在无会话分支的表现。
5. **媒体响应边界**（P0-3）：锁定的 Tauri API 接收完整字节体。Windows 上的 Range 分窗与播放兼容性待确认。
6. **CSP 是否拦截内联 `onerror`**（P2-3）：需在真实构建里制造坏封面，验证兜底是否生效。
7. **扫描端点**（P1-1）：桌面任务管理已移除，当前版本不纳入验收。
8. **`/search/suggest` 是否存在**（`net.js:211`）：未验证端点，失败时被 `.catch(() => null)` 静默吞掉。

**风险与取舍**：

- **端点策略表**：需枚举所有在用端点，遗漏会造成功能回归。建议实施时先从 `client/net.js` 与 `app.js` 提取全部 `GET`/`POST` 调用点生成清单，再逐条建表，并保留一个仅在 debug 构建生效的「宽松模式」用于排查。
- **持久化拆分**：需一次性迁移旧 `store.json`（含 `token_encrypted` 兼容），迁移失败必须保留原文件而非静默丢弃。
- **异步化改造**：会改变命令的并发语义。需确认 `state_set` 与 `logout` 的先后顺序不会产生「退出后又被写入播放状态」的竞态——建议 Rust 侧对 store 写入加序号 / 会话代际校验。

---

## 附：一句话结论

当前仍需处理媒体整包缓冲、会话与播放状态非原子写入、列表截断和歌单缓存失效。Windows 窗口响应、关窗完成语义和上游媒体行为待实测。优先按第 5 章修复，并以第 6 章验收。
