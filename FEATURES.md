# FnTune 功能清单与实现状态

> 快照日期：2026-12-07 · 对应版本：`v0.1.0`（`FnTune_0.1.0_x64-setup.exe`）
> 服务端基线：fnOS `trim.music` v1.1.19 / `mediasrv` 0.8.46
> 判定依据：实机验证 + 源码核对（`client/net.js` 的 API 调用点、`src-tauri/src/api.rs` 的白名单）
>
> **2026-12-07 复核**：新增第九节「假实现与死开关清单」，逐条给出源码证据。原有各节编号保持不变。

---

## 一、已实现并实机验证（27 项）

| 功能 | 验证证据 |
|---|---|
| 连接 NAS（地址校验 / 归一化） | `parse_base` 单测；`:5666` → `:5667` 自动升级 |
| 独立音乐账号密码登录 | SHA-256 → `music-token` 落盘 `%APPDATA%\FnTune\store.json` |
| **NAS 账号（OAuth）登录** | 子窗口打开 `/signin?client_id=…&redirect_uri=fnmusic://oauth` → 拦回调取 code → `/user/auth-login`；`signin_url`/`extract_code` 单测 |
| 会话持久化 + 自动恢复 | 重启后 `HYDRATE_OK`，无需重新登录 |
| 播放状态持久化 | 重启回到上次曲目与位置（实测 37s）、**暂停态**、队列/音量/播放模式全恢复 |
| **令牌 DPAPI 加密存储** | `token_encrypted: true`，密文经 base64 入盘；只有当前 Windows 用户可解；旧版明文自动升级 |
| 曲库列表（曲目 / 专辑 / 歌手 / 风格） | 2453 曲目 / 817 专辑 / 1142 歌手 / 33 风格 |
| 封面加载 | `fnmedia://` 代理注入 token，实测 1425×1425 |
| **真实封面接入全站** | 播放条 / 曲目表 / 专辑墙 / 详情头 / 四宫格均用服务端封面，缺省时生成式 SVG 兜底 |
| 音频播放（Range / seek） | `duration=338.55s, readyState=4, paused=false` |
| **DSD/DTS/APE 转码播放** | `/track/transcode` → fMP4 HLS → hls.js 1.7.4（`client/vendor/`）；实测 `duration=338.55, currentTime=7.78, hls=true` |
| 收藏增删 | `POST /favorite-track/create|delete`，失败回滚 |
| 播放条控制 | 播放 / 暂停 / 上一首 / 下一首 / 进度 / 音量 / 4 种播放模式 |
| 播放队列（增删 / 排序 / 清空） | 队列抽屉可操作 |
| 命令面板（Ctrl+K） | 分组命令 + 歌曲搜索 |
| 快捷键 | Ctrl+K / P / F / ,、Space、← / →、L、M、F、Esc |
| 深色 / 浅色 + 5 套强调色 | 令牌从 `ui/prototype/index.html` 原样迁移 |
| **歌词滚动** | `/lyric/list?trackGUID=` → LRC 解析 → 逐行高亮 + 自动居中滚动 + 点击跳转；偏移（±10s / 0.1s 步进）与字号生效 |
| **专辑详情** | `/album/detail` + `/track/album-detail/list` 真实曲目；整轨 CUE 提示条按真实数据 |
| **歌手详情** | `/artist/detail` + `/track/artist-detail/list`；歌曲/专辑/简介三 tab |
| **歌单** | `/playlist/detail` + `/track/playlist-detail/list`；四宫格封面取真实曲目封面。⚠ 2026-12-07 修复：歌单页曾恒为空（`store.playlists` 未与服务端同步） |
| **歌单写操作** | `create` / `edit` / `delete` / `add-track` / `remove-track`（参数已实测）；E2E 跑通 create→add→rename→delete 全链路 |
| **文件夹浏览** | `GET /folder-view/list?parentPath=…` 真实目录树 + 曲目；根路径取自 `GET /shared-library/list`（member 可读）。⚠ 2026-12-07 修复：原为 10 个 mock 目录 |
| **收藏（单曲 / 整专辑 / 批量）** | `favorite-track/create\|delete` body 是 `{trackGUID}` 单数。⚠ 2026-12-07 修复：原发 `trackGuid` 小写，服务端静默失败，收藏实际从未生效 |
| **服务端搜索** | `/search/track\|album\|artist\|playlist` 四 tab + 关键词高亮 + 搜索历史 |
| **风格详情** | `/genre/detail` + `/track/genre-detail/list` |
| **系统媒体控制** | `navigator.mediaSession`（metadata / playbackState / 位置 / 播放键动作绑定） |
| **音乐库管理** | `/app-center/authed-dir/list` + `/sub/list?parent=` 子目录浏览（**仅 admin 可见**，member 显示"仅管理员账号可见"提示） |
| 播放位置预载（不自动出声） | `load()` + `loadedmetadata` 后 seek，仅取元数据 |
| 打包（NSIS 安装包） | `FnTune_0.1.0_x64-setup.exe` 2.31 MB；`fntune.exe` 9.61 MB（含 hls.js） |
| 端到端自动化钩子 | 仅 debug 构建（`FT_E2E_*` 驱动真实登录 + 转码 + 第二批自检） |

## 二、未实现 — 导航页（✅ 2026-12-07 全部完成）

### 1. 文件夹页 ✅ 已实现
- **端点形状已逆向**：`GET /folder-view/list?parentPath=<绝对路径>&sort=title,asc` → `{folder:{name,path,itemCount,folders,tracks}}`
- **根路径来源**：`GET /shared-library/list`（member 可读）
- **现状**：目录树 + 上级导航 + 按目录列真实曲目

### 2. 收藏页 · 专辑 tab ✅ 已实现
- **端点形状已逆向**：服务端只有**曲目级**收藏，没有「收藏的专辑」端点
- **现状**：专辑列表按收藏曲目的 `alId` 聚合（与官方客户端同一语义）；专辑详情的红心 = 收藏该专辑全部曲目

---

## 三、未实现 — 播放器（4 项）

### 3. 频谱可视化
- **现状**：`Math.sin` 假动画
- **缺**：WebAudio `AnalyserNode` + `AudioContext` 实时取频段
- **备注**：需把 `<audio>` 接到 `MediaElementAudioSourceNode`（跨域需 CORS，fnmedia 代理已放行）

### 4. 均衡器
- **现状**：只改 `store.set.eqBands` 里的 UI 数字
- **缺**：WebAudio `BiquadFilterNode` × 10 段（31Hz–16kHz）真实接入

### 5. 响度均衡 / 音频增强
- **现状**：纯开关
- **缺**：`set-audio-enhancement` 命令或 `DynamicsCompressorNode`

### 6. 歌词翻译行
- **现状**：翻译开关存在，但服务端翻译是独立 `source:2` 条目，按时间轴对齐后仅在有值时显示
- **缺**：本批已实现对齐逻辑，实测库内曲目未验证到翻译条目（测试账号曲库无翻译）

---

## 四、未实现 — 系统集成（5 项）

| # | 功能 | 缺什么 |
|---|---|---|
| 7 | **系统媒体控制（原生 SMTC）** | 已用 `navigator.mediaSession` 实现（metadata / 状态 / 位置 / 播放键）。若 WebView2 宿主不透传到 Windows 媒体面板，需原生 SMTC：`windows` crate **0.52** 的 `Windows::Media::Control`（0.61+ 已移除该模块，且与 tauri 2 的 windows 0.61 存在版本并存问题；WinRT 异步桥接需 STA 线程） |
| 8 | 媒体键（播放 / 上一首） | 依赖 #7 的透传；`navigator.mediaSession.setActionHandler` 已绑定，需确认系统键能触发 |
| 9 | 托盘驻留 + 最小化到托盘 | 原型写的是"最小化到托盘"，实际是关窗；需 `tauri-plugin-tray-icon` |
| 10 | 任务栏跳转列表 | 需 Windows `JumpList` |
| 11 | 自动更新 | 需 `tauri-plugin-updater` + 更新服务器 |
| 12 | 代码签名 | 未签名，SmartScreen 会拦截安装包 |

---

## 五、未实现 — 连接与账号（4 项）

| # | 功能 | 现状 | 缺什么 |
|---|---|---|---|
| 13 | mDNS 自动发现 | 无 | 官方用 `_trim_music._tcp`，发现后地址落 `host:5666`；需 Rust mDNS 扫描 |
| 14 | fnID / 公网中继 | 无 | 需 fnOS 云账号体系 |
| 15 | 访问码（access code） | 无 | 官方有 `access-code-required` 阶段；正则 `/^[a-z\d]{6,32}$/iu` |
| 16 | 多服务器切换 | 无 | 当前单服务器，`store.json` 只存一个 base |

---

## 六、未实现 — 管理与写操作（6 项）

| # | 功能 | 现状 | 服务端端点 |
|---|---|---|---|
| 25 | 刮削 / 校正元数据任务 | 未接入 | 刮削 / 校正的专用触发端点（未逆向到） |
| 26 | 用户管理 | mock（`/user/list` 已验可用，未接 UI） | `/user/list|create|edit|delete` |
| 27 | 共享库管理 | 无 | `/shared-library/*` |
| 28 | 下载到本地 | 未接入 | `/download/track/*` |
| 29 | 歌词下载任务 | 未接入 | 歌词下载触发端点（未逆向到） |
| 30 | 服务器设置（转码 / 缓存 / 队列） | mock | `/settings/server`（已验可用） |

> **写操作裁剪说明**：v1 只接了**歌单**这一类写操作（增删改 + 加曲目，均带失败回滚）。
> 其余写操作未接，避免在缺少幂等与回滚设计时造成数据丢失。

---

## 七、未实现 — 体验与工程（6 项）

| # | 功能 | 现状 | 缺什么 |
|---|---|---|---|
| 31 | 证书固定（严格模式） | 已实现**严格模式**（用户把 fnOS 证书放到 `%APPDATA%\FnTune\server.pem` 即启用严格校验）+ 指纹展示；**自动 TOFU 未实现** | Rust 生态里 reqwest/native-tls 都不暴露对端证书（`peer_certificates` 未公开），自动记录指纹需要 TLS 层自行取证书，只有 OpenSSL 后端的 `openssl` crate 支持而它要求额外运行时 |
| 32 | 失败重试 / 断线重连 | 无 | 需退避重试 + 连接状态机 |
| 33 | 虚拟列表 | 全量重绘 | 十万级曲库会卡；需窗口化渲染 |
| 34 | 深链 / 协议注册 | `fnmusic://` 已注册（OAuth 回调用），但未做深链解析 | `fnmusic://track/<guid>` 之类的打开链接 |
| 35 | 多语言 | 仅简体中文 | 设计稿 §8 明确其余为占位 |
| 36 | 单实例 | 可开多个实例 | 需单实例锁 + 二次启动提到前台 |
| 37 | 日志查看 / 崩溃上报 | 仅 `probe.log` | 需 `tauri-plugin-log` + 用户可见的反馈入口 |

---

## 八、实施进度

### 第一批 — 解锁核心体验（✅ 已完成 2026-12-06）

| 项 | 状态 |
|---|---|
| DSD 播放（转码 + fMP4 HLS + hls.js） | ✅ 实测可播 |
| NAS 账号 OAuth 登录 | ✅ 子窗口 + 回调拦截 |
| 歌词滚动 | ✅ LRC 解析 + 高亮 |
| 专辑 / 歌手详情 | ✅ |
| 歌单（读 + 写） | ✅ 四宫格封面 + 增删改 |
| 服务端搜索 | ✅ 四 tab |
| 系统媒体（mediaSession） | ✅ |

### 第二批 — 管理能力与安全加固（✅ 已完成 2026-12-06）

| 项 | 状态 |
|---|---|
| 音乐库管理（授权目录 + 子目录） | ✅ 仅 admin 可见，member 有明确提示 |
| 歌单写操作 | ✅ create/edit/delete/add-track/remove-track + 失败回滚 |
| TLS 严格模式 + 指纹展示 | ✅（自动 TOFU 降级为「严格模式 + 指纹展示」，原因见 §7-31） |
| 令牌 DPAPI 加密 | ✅ |

### 第三批 — 剩余项（未开始）

`#25 刮削/校正` · `#26 用户管理` · `#27 共享库` · `#28 下载` · `#29 歌词下载任务` · `#30 服务器设置`
`#3 频谱` · `#4 均衡器` · `#5 响度均衡` · `#6 歌词翻译`
`#7 原生 SMTC` · `#8 媒体键` · `#9 托盘` · `#10 跳转列表` · `#11 自动更新` · `#12 代码签名`
`#13 mDNS` · `#14 fnID/中继` · `#15 访问码` · `#16 多服务器`
`#1 文件夹页` · `#2 收藏页专辑 tab`
`#32 断线重连` · `#33 虚拟列表` · `#34 深链` · `#35 多语言` · `#36 单实例` · `#37 日志面板`

### 第四批 — 假实现清理（进行中 · 详见第九节）

按「用户可见度 × 修复成本」排序：

1. **歌单页恒为空**（`net.js` hydrate）—— ✅ **2026-12-07 已修**：`store.playlists` 未与服务端同步，已补同步 + 回归用例
2. **收藏页专辑 tab + 专辑收藏按钮** —— ✅ **2026-12-07 已修**：专辑 guid 当曲目 guid 用；服务端只有曲目级收藏，改为按 `alId` 聚合 + 逐首收藏
3. **移除文件夹死循环** —— ✅ **2026-12-07 已修**：`onok` 指回自身；该按钮本就无 UI 入口（死代码）
4. **假成功写操作**（批量收藏 / 存为歌单 / 清空记录）—— ✅ **2026-12-07 已修**：三处只报成功从不落库，现已接真实端点
5. **收藏参数名 bug**（`trackGuid` → `trackGUID`）—— ✅ **2026-12-07 已修**：服务端静默返回 `100001`，收藏功能实际从未生效
6. **文件夹页假目录** —— ✅ **2026-12-07 已修**：改为接 `GET /folder-view/list`，根路径取自 `GET /shared-library/list`
7. **用户管理页 mock**（`data.js:219`）—— 接 `/user/list|create|edit|delete`
8. **死开关清理**（9.1 表 16 项）—— 逐项「接线或隐藏」
9. **队列落盘截断 200**（`net.js:233`）—— 改全量落盘
10. **网格虚拟化**（`app.js:146`）
11. **原生 SMTC**（`smtc.rs` 未编译）—— 需解决 `windows` crate 版本并存
12. **托盘 / 最小化到托盘**（`tauri-plugin-tray-icon`）

---

## 九、假实现与死开关清单（2026-12-07 源码复核）

前八节列的是「功能缺失」；本节列的是**UI 上看得见、点得动，但背后没有接线**的部分。
判定方式：逐条 grep 消费点，确认设置项是否有读取方、页面是否有真实数据源。

### 9.1 死开关 — 设置项有控件，无任何读取方

| 设置项 | 位置 | 证据 |
|---|---|---|
| 频谱可视化 | `client/app.js:646` | `Math.sin` 造动画；全项目 `AnalyserNode` 0 命中 |
| 均衡器 10 段 | `client/app.js:545` | 只改 `store.set.eqBands` 数字；`AudioContext`/`BiquadFilter` 0 命中 |
| 响度均衡 | `client/app.js:541` | `store.set.loudness` 无读取方 |
| 转码格式 | `client/app.js:538` | `store.set.trans` 无读取方；转码请求写死 `{codec:'flac', bitrate:256}`（`client/net.js:685`） |
| 播放音质 | `client/app.js:537` | `store.set.quality` 仅用于顶栏文字展示（`app.js:91`），不影响请求 |
| 自动缓存 / 网络切换 | `client/app.js:539-540` | `autoCache`/`cache` 无读取方 |
| 液态玻璃 / 高级动画 | `client/app.js:529-530` | CSS 无 `data-glass`/`data-anim` 规则 |
| 频谱配色 | `client/app.js:532` | `store.set.specColor` 无读取方 |
| 界面语言 | `client/app.js:533` | `store.set.lang` 无读取方，无 i18n 框架 |
| 主题「跟随系统」 | `client/app.js:1131` | 只弹 toast；CSS 无 `data-theme=auto`，未接 `prefers-color-scheme` |
| 服务器「转码上限」 | `client/app.js:631` | `store.set.bitrate` 无读取方（同上，转码写死 256） |
| 服务器「缓存目录 / 清理」 | `client/app.js:632` | 纯 `toast` 假反馈 |
| 检查更新 | `client/app.js:565` | 纯 `toast` |
| 「在文件管理器打开」 | `client/app.js:391` | 纯 `toast` |
| 「复制文件名」 | `client/app.js:748` | 纯 `toast` |
| 用户「权限」按钮 | `client/app.js:611` | 纯 `toast` |

### 9.2 假数据页 — 页面能渲染，但不是真实数据

| 页面 | 位置 | 问题 |
|---|---|---|
| 歌单页 | `client/net.js`（hydrate） | ✅ **2026-12-07 已修**：`hydrate()` 只灌全局 `PLAYLISTS`，从未同步 `store.playlists`，而视图读的是 `store.playlists` → 生产环境歌单页恒为空。修复：hydrate 末尾补 `store.playlists = PLAYLISTS.map(...)` + 回归用例 |
| 文件夹页 | `client/app.js` `VIEWS.folders` | ✅ **2026-12-07 已修**：原用 `store.folders`（`FOLDERS` 的浅拷贝，含 10 个 mock 目录名），且 `refill(FOLDERS, [])` 清的是全局数组、清不到副本 → 生产环境一直显示假目录。改为接服务端 `GET /folder-view/list?parentPath=…`，根路径取自 `GET /shared-library/list`（member 可读；`/app-center/authed-dir/list` 是 admin only） |
| 用户管理页 | `client/data.js:219`、`client/net.js:579` | 数据源是 `USERS` mock；`hydrate()` 后被重置为当前用户单条；`adduser`/`switchuser` 只改内存 |
| 收藏页「专辑」tab | `client/app.js` `VIEWS.favorites` | ✅ **2026-12-07 已修**：原用 `store.favs` 匹配**专辑** guid，但 `store.favs` 存的是**曲目** guid → 恒为空。改为按收藏曲目的 `alId` 聚合出专辑（与官方客户端同一语义） |
| 专辑详情「收藏」按钮 | `client/app.js` `VIEWS.album` | ✅ **2026-12-07 已修**：原把专辑 guid 当曲目 guid 传给 `/favorite-track/create` → 服务端拒绝。服务端只有**曲目级**收藏（官方客户端的专辑页也没有「收藏专辑」按钮），改为逐首收藏/取消这张专辑下的全部曲目 |
| 移除文件夹 | `client/app.js` `ACT.rmfolder` | ✅ **2026-12-07 已修**：原 `onok` 指回自身 → 确认框套确认框；且该按钮无任何 UI 入口（死代码）。现在只退出当前目录，不动服务端 |
| 关注歌手 | `client/app.js` `ACT.follow` | `store.follow` 仅内存，不落盘、切页即丢 |
| 首页「最近添加 14 张专辑」 | `client/app.js` | 硬编码文案与数字 |
| 搜索历史 | `client/app.js` | 仅内存，重启即丢（未进 `settings.json`） |

### 9.2.1 假成功写操作 — 只报成功，从不落库（✅ 2026-12-07 已修）

| 操作 | 原状 | 现状 |
|---|---|---|
| 批量收藏（`msfav`） | 只改 `store.favs` 内存，服务端无记录 | 逐首 `POST /favorite-track/create`，失败的单独回滚 |
| 存为歌单（`qsave`） | 只往 `store.playlists` 插一条本地假歌单 | `POST /playlist/create` + `POST /playlist/add-track`，两步成功才写本地 |
| 清空播放记录（`clearrecent`） | 只清 `store.recent` 内存 | `POST /play-history/delete {trackGUIDs:[…]}`（服务端只有按 guid 删除，无「清空全部」端点） |

### 9.2.2 收藏功能曾整体失效（✅ 2026-12-07 已修）

`POST /favorite-track/create|delete` 的参数名服务端只认 **`trackGUID`**（单数）。
原代码发的是 `trackGuid`（小写 uid）→ 服务端返回 `100001 unknown error`，而客户端的
乐观更新让 UI 看起来收藏成功了。实测确认：

```
favorite-track/create {trackGUID: "<guid>"}  → {"code":0}
favorite-track/create {trackGuid:  "<guid>"}  → {"code":100001,"msg":"unknown error"}
```



### 9.3 系统集成 — 整块缺失

| 功能 | 证据 |
|---|---|
| 原生 SMTC | `src-tauri/src/smtc.rs`（147 行）存在，但 `main.rs` **无 `mod smtc;`**，`Cargo.toml` 的 `windows` 依赖被注释 → **整个文件从未编译** |
| 托盘 / 最小化到托盘 | `tauri-plugin-tray-icon` 未引入；`client/app.js:1336` 只弹「最小化到托盘」toast |
| 任务栏 JumpList / 自动更新 / 代码签名 | 无依赖、无配置 |
| mDNS 发现 / 多服务器切换 / 访问码 / 单实例锁 / 深链解析 / 日志面板 / 多语言 | 无实现（`fnmusic://` 仅作 OAuth 回调，未做深链解析） |

### 9.4 工程缺口

| 问题 | 证据 |
|---|---|
| 网格未虚拟化 | `client/app.js:146` `vgrid` 只按批追加、不回收；表格式已做（`OVERSCAN`），网格未做 |
| 队列落盘截断 200 首 | `client/net.js:233`；「播放全部」可入队数千首 → 恢复时静默丢尾 |
| 媒体代理整包读入内存 | `src-tauri/src/media.rs:247` `resp.bytes()` 先全量读，再截窗 → 大文件内存峰值仍线性 |
| `probe.log` 无轮转 | `src-tauri/src/api.rs:521` 无限追加 |
| 断线重连 / 退避重试 | 无（`client/net.js:835` 有 `ponytail` 注释自认） |

### 9.5 建议处理顺序

1. **9.2 假数据页** — 用户一眼能看出的空功能
2. **9.1 死开关** — 要么接线，要么从设置里隐藏
3. **9.4 队列截断 / 网格虚拟化** — 数据量上来会崩
4. **9.3 托盘 + SMTC** — 桌面体验刚需
5. **服务端写操作（第六节）** — v1 主动裁剪，需先设计幂等与回滚

---

## 十、服务端接口备忘（逆向实测）

| 事项 | 结论 |
|---|---|
| API 基址 | `https://<host>:5667/music/api/v1`（`:5666` 是 HTTP，302 到 HTTPS） |
| 认证载体 | **只有** `Cookie: music-token=<token>` 生效。`Authorization: Bearer` / `?token=` / `token:` 头一律 `99999 INVALID TOKEN` |
| 密码 | 服务端只认 **SHA-256 hex**（Web 端 `sha256(raw)`），明文返回 `120001` |
| 错误码 | `0` 成功 · `99999` token 无效 · `120001` 未授权/密码错 · `100001` 未知错 · `100002` 参数错 |
| 封面 | `coverId` **必须带** `track_`/`album_`/`artist_` 前缀（剥掉会 400）；`size` 参数被服务端忽略；需鉴权（无 cookie → 401） |
| 排序 | `sort={"field":"newTrackAddedAt","order":"desc"}`（JSON 串）；字段别名 `createdAt→newTrackAddedAt`、`trackNumber→trackNo` |
| `authx` 签名 | **服务端不校验**（好签名 / 坏签名 / 空签名 / 过期时间戳响应完全一致）→ 客户端不实现 |
| 转码 | `POST /track/transcode` body 是 `{guid, output:{codec,bitrate}}`（**不是** `trackGuid`），返回 `{status:"success", url:"/music/api/v1/track/hls/<guid>/preset.m3u8"}`；HLS 为 fMP4（`init.mp4` + `00000.m4s`，2 秒分片） |
| 转码心跳 | `POST /track/transcode/heartbeat` + 停止时 `POST /track/transcode/quit`（不 quit 会堆积服务端任务） |
| 歌词 | `GET /lyric/list?trackGUID=`（参数名全大写 GUID）；返回 `{list:[{guid,source,content}]}`，`source:1` 原文 |
| 搜索 | `GET /search/track?q=`（`search/suggest` 返回 `{track:{total,items}}`） |
| **收藏写** | `POST /favorite-track/create\|delete` body 是 **`{trackGUID:"<单个 guid>"}`（单数）**。写成 `trackGuid`（小写 uid）服务端返回 `100001 unknown error` —— 收藏会静默失效。官方客户端同样只提供单数参数，没有批量端点 |
| **播放历史清理** | `POST /play-history/delete` body 是 **`{trackGUIDs:["<guid>",…]}`（复数数组）**。服务端没有「清空全部」端点，要清空只能把当前列表的 guid 全传一次 |
| **文件夹浏览** | `GET /folder-view/list?parentPath=<绝对路径>&sort=title,asc` → `{folder:{name,path,itemCount,folders:[{name,path,itemCount}],tracks:[曲目]}}`。`parentPath` 必须是服务端认可的路径：传空串 → `100002`，传 `/` 或非授权路径 → `100005` |
| **音乐库根目录** | `GET /shared-library/list` → `{list:[{guid,name,path,…}]}`，`path` 即 folder-view 的根路径（如 `/vol2/1000/raid/media/music`）。**member 账号可读**；`GET /app-center/authed-dir/list` 与 `GET /settings/server` 是 admin only |
| **歌单创建** | `POST /playlist/create` body `{name}` → `{guid,name,coverId,createdAt,updatedAt}`。加曲目 `POST /playlist/add-track {guid,trackGUIDs:[…]}` |
| 详情参数名 | 专辑 `albumGUID`、歌手 `artistGUID`、歌单 `playlistGUID`、风格 `genreGUID`（**全部大写 GUID**） |
| NAS OAuth | `GET /sys/config` → `data.nasOAuth.clientId`；`/signin?client_id=…&redirect_uri=…&app_name=brand.music` → 回调带 `code` → `POST /user/auth-login {code, deviceId}` |
| COEP | API 响应带 `cross-origin-embedder-policy: require-corp` → WebView 内直连跨域媒体必被拦，必须走 Rust 代理 |
| Windows scheme | Tauri 2 把自定义 scheme 映射为 `http://<scheme>.localhost`，**不是** `fnmedia://`；写错则 WebView2 完全不请求 |
| HLS 跨域 | hls.js 用 XHR 拉 m3u8/分片 → fnmedia 代理必须返回 `Access-Control-Allow-Origin` 与 OPTIONS 预检响应 |

---

## 十一、当前测试覆盖

| 测试 | 位置 | 数量 |
|---|---|---|
| Rust 单元测试 | `src-tauri/src/{api,oauth,media,tls,secret,store}.rs` | 29（SHA-256 向量、地址归一化、地址拒绝、路径白名单、OAuth URL 生成、OAuth code 提取、HLS 文件名白名单、guid 白名单、base 拆分、指纹短格式、DPAPI 往返、密文识别、端点表白名单、四文件原子写与 .bak 回退、旧格式迁移等） |
| 前端纯函数测试 | `client/{net,config,lifecycle,playbar,scroll}.test.mjs` | 48（地址解析、排序映射、封面前缀、错误码映射、字段映射、媒体 URL、LRC 解析 ×2、播放条进度同源、布局不溢出、页面滚动分区、**收藏 trackGUID 参数名 ×5、播放历史 trackGUIDs、folder-view 目录解析**等） |
| 端到端自动化 | debug 构建 + `FT_E2E_*` | 登录 → 灌数据 → 播放 → 恢复断言 → 转码 HLS 播放断言 → 目录/歌单写操作自检 |
| 手工验收 | 见 `README.md` | 封面 / 音频 / 转码 / 恢复 / 打包 |

> 前端测试运行：`node --test client/*.test.mjs`（当前 38 项全通过）。
> Rust 测试运行：`cd src-tauri && cargo test`（需 Windows MSVC 环境）。

### 开发注意

前端资源变更需要重新嵌入 exe。**用 `cargo tauri dev` 开发**（CLI 会正确处理 frontendDist 变化）；
若用裸 `cargo build`，需先 `cargo clean -p fntune` 再构建，否则会跑旧资源。

`src-tauri/build.rs` 已 emit `cargo:rerun-if-changed=<client 目录>`，但 cargo 只比对 build script 的**输出哈希**，
因此**逐文件 emit 会导致源码改动被误判为 Fresh**（只 emit 目录本身才对）。
