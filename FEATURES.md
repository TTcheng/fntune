# FnTune 功能清单与实现状态

> 快照日期：2026-12-13 · 对应版本：`v0.1.1`
> 服务端基线：fnOS `trim.music` v1.1.19 / `mediasrv` 0.8.46
> 判定依据：实机验证 + 源码核对（`client/net.js` 的 API 调用点、`src-tauri/src/api.rs` 的白名单）
>
> **2026-12-07 复核**：新增第九节「假实现与死开关清单」，逐条给出源码证据。原有各节编号保持不变。
>
> ⚠️ 本项目为**非官方**第三方客户端，与飞牛（fnOS）无隶属、授权或背书关系。第十节记录的是对**自有设备**的实测结果，接口没有公开文档、可能随时失效；使用与再分发前请自行确认合规性。

---

## 一、已实现并实机验证（28 项）

> 另有 4 项已实现但尚未在真实 NAS 上验证：频谱可视化、均衡器、响度均衡、自动更新检测（见第三 / 四节）。

| 功能 | 验证证据 |
|---|---|
| 连接 NAS（地址校验 / 归一化） | `parse_base` 单测；`:5666` → `:5667` 自动升级 |
| 独立音乐账号密码登录 | SHA-256 → `music-token` 落盘 `%APPDATA%\FnTune\session.json` |
| 会话持久化 + 自动恢复 | 重启后 `HYDRATE_OK`，无需重新登录 |
| 播放状态持久化 | 重启回到上次曲目与位置（实测 37s）、**暂停态**、队列/音量/播放模式全恢复 |
| **令牌 DPAPI 加密存储** | `token_encrypted: true`，密文经 base64 入盘；只有当前 Windows 用户可解；旧版明文自动升级 |
| 曲库列表（曲目 / 专辑 / 歌手 / 风格） | 2453 曲目 / 817 专辑 / 1142 歌手 / 33 风格 |
| **真实封面接入全站** | 播放条 / 曲目表 / 专辑墙 / 详情头 / 四宫格均用服务端封面（实测 1425×1425），缺省时生成式 SVG 兜底。⚠ 2026-12-07 修复：兜底曾因 CSP 拦掉内联 `onerror` 而从不执行，已改用委托 error 监听 |
| 音频播放（Range / seek） | `duration=338.55s, readyState=4, paused=false` |
| **DSD/DTS/APE 转码播放** | `/track/transcode` → fMP4 HLS → hls.js 1.7.4（`client/vendor/`）；实测 `duration=338.55, currentTime=7.78, hls=true` |
| **收藏（单曲 / 整专辑 / 批量）** | `favorite-track/create\|delete` body 是 `{trackGUID}` 单数。⚠ 2026-12-07 修复：原发 `trackGuid` 小写，服务端静默失败，收藏实际从未生效 |
| 播放条控制 | 播放 / 暂停 / 上一首 / 下一首 / 进度 / 音量 / 4 种播放模式 |
| 播放队列（增删 / 排序 / 清空） | 队列抽屉可操作 |
| 命令面板（Ctrl+K） | 分组命令 + 歌曲搜索 |
| 快捷键 | Ctrl+K / P / F / ,、Space、← / →、L、M、F、Esc |
| 深色 / 浅色 + 5 套强调色 | 令牌从 `ui/prototype/index.html` 原样迁移 |
| **歌词滚动** | `/lyric/list?trackGUID=` → LRC 解析 → 逐行高亮 + 自动居中滚动 + 点击跳转；偏移（±10s / 0.1s 步进）与字号生效 |
| **专辑详情** | `/album/detail` + `/track/album-detail/list` 真实曲目；整轨 CUE 提示条按真实数据 |
| **歌手详情** | `/artist/detail` + `/track/artist-detail/list`；歌曲/专辑/简介三 tab |
| **风格详情** | `/genre/detail` + `/track/genre-detail/list` |
| **歌单** | `/playlist/detail` + `/track/playlist-detail/list`；四宫格封面取真实曲目封面。⚠ 2026-12-07 修复：歌单页曾恒为空（`store.playlists` 未与服务端同步） |
| **歌单写操作** | `create` / `edit` / `delete` / `add-track` / `remove-track`（参数已实测）；E2E 跑通 create→add→rename→delete 全链路 |
| **文件夹浏览** | `GET /folder-view/list?parentPath=…` 真实目录树 + 曲目；根路径取自 `GET /shared-library/list`（member 可读）。⚠ 2026-12-07 修复：原为 10 个 mock 目录 |
| **服务端搜索** | `/search/track\|album\|artist\|playlist` 四 tab + 关键词高亮 + 搜索历史 |
| **系统媒体控制** | `navigator.mediaSession`（metadata / playbackState / 位置 / 播放键动作绑定） |
| **音乐库管理** | `/app-center/authed-dir/list` + `/sub/list?parent=` 子目录浏览（**仅 admin 可见**，member 显示"仅管理员账号可见"提示） |
| 播放位置预载（不自动出声） | `load()` + `loadedmetadata` 后 seek，仅取元数据 |
| 打包（NSIS 安装包） | `FnTune_0.1.0_x64-setup.exe` 2.31 MB；`fntune.exe` 9.61 MB（含 hls.js）。⚠ 2026-12-13：0.1.1 的体积待 CI 产出后回填 |
| 端到端自动化钩子 | 仅 debug 构建（`FT_E2E_*` 驱动真实登录 + 转码 + 第二批自检） |

## 二、未实现 — 导航页（✅ 2026-12-07 全部完成）

### 1. 文件夹页 ✅ 已实现
- **端点形状已实测**：`GET /folder-view/list?parentPath=<绝对路径>&sort=title,asc` → `{folder:{name,path,itemCount,folders,tracks}}`
- **根路径来源**：`GET /shared-library/list`（member 可读）
- **现状**：目录树 + 上级导航 + 按目录列真实曲目

### 2. 收藏页 · 专辑 tab ✅ 已实现
- **端点形状已实测**：服务端只有**曲目级**收藏，没有「收藏的专辑」端点
- **现状**：专辑列表按收藏曲目的 `alId` 聚合（与官方客户端同一语义）；专辑详情的红心 = 收藏该专辑全部曲目

---

## 三、未实现 — 播放器（1 项）

> 频谱 / 均衡器 / 响度均衡这三项的**代码证据**见[第九节 9.1 死开关](#91-死开关--设置项有控件无任何读取方)，此处只写「要做什么」。

### 3. 频谱可视化 ✅ 已实现（2026-12-12）
- **实现**：WebAudio `AnalyserNode`（fftSize 2048）+ `MediaElementAudioSourceNode`。
  链路：`audio → EQ×10 → DynamicsCompressor → Gain → Analyser → destination`（`client/net.js` 的 WebAudio 图）。
- **取数**：`getByteFrequencyData` → 按 30Hz–16kHz 对数分箱成 32 根条（0–1），`FN.spectrum(32)`。
- **CORS**：`<audio>` 设 `crossOrigin='anonymous'`；fnmedia 代理的响应已带 `Access-Control-Allow-Origin: *`，
  否则 `MediaElementSource` 只会输出静音。
- **样式**：`常规 / 点阵 / 彩色波形 / 彩色分段 / 跟随背景` 五种映射到 `.spectrum.sp-*` class；
  `频谱配色`（跟随主题色 / 跟随封面 / 单色）写进 `--spec-c1/--spec-c2` CSS 变量。**两个死开关已接线**。
- **诚实降级**：没有分析器时（未播放 / 建图失败）画静止基线，不编造动画数据。
- **安全约束**：`MediaElementSource` 只能建一次，且创建后 `<audio>` 的声音全部走图 ——
  所以建图失败就完全不建（宁可没效果，不能没声音）。`enableGraph` 并发调用复用同一个 Promise。
- 回归：`client/audio.test.mjs`（6 例）、`client/spectrum.test.mjs`（3 例，Chromium）。

### 4. 均衡器 ✅ 已实现（2026-12-12）
- **实现**：WebAudio `BiquadFilterNode` × 10 段（31Hz / 62 / 125 / 250 / 500 / 1k / 2k / 4k / 8k / 16k，
  `type='peaking'`，Q=1.1），增益直接取 `store.set.eqBands`（±12 dB）。
- **接线**：预设切换、拖动滑块、播放条上的开关、设置页开关都调 `syncEq()` 推给图。
- 拖动时实时生效（不等重绘完成）。

### 5. 响度均衡 / 音频增强 ✅ 已实现（2026-12-12）
- **实现**：`DynamicsCompressorNode`（阈值 -26dB / 比率 12:1 / knee 24 / attack 4ms / release 250ms）
  + 主增益补偿 1.6×，近似 EBU R128 的压平效果。
- 关闭时还原为原始参数（阈值 0 / 比率 1 / 增益 1）。

### 6. 歌词翻译行
- **现状**：翻译开关存在，但服务端翻译是独立 `source:2` 条目，按时间轴对齐后仅在有值时显示
- **缺**：对齐逻辑已实现，实测库内曲目未验证到翻译条目（测试账号曲库无翻译）

---

## 四、未实现 — 系统集成（5 项）

| # | 功能 | 缺什么 |
|---|---|---|
| 7 | **系统媒体控制（原生 SMTC）** | 已用 `navigator.mediaSession` 实现（metadata / 状态 / 位置 / 播放键）。若 WebView2 宿主不透传到 Windows 媒体面板，需原生 SMTC：`windows` crate **0.52** 的 `Windows::Media::Control`（0.61+ 已移除该模块，且与 tauri 2 的 windows 0.61 存在版本并存问题；WinRT 异步桥接需 STA 线程） |
| 8 | 媒体键（播放 / 上一首） | 依赖 #7 的透传；`navigator.mediaSession.setActionHandler` 已绑定，需确认系统键能触发 |
| 9 | 托盘驻留 + 最小化到托盘 | 原型写的是"最小化到托盘"，实际是关窗；需 `tauri-plugin-tray-icon` |
| 10 | 任务栏跳转列表 | 需 Windows `JumpList` |
| 11 | 自动更新 | ✅ **已实现（检测 + 打开下载页）** | 查 GitHub Releases（`src-tauri/src/update.rs`），版本比较与链接白名单在 `update_core.rs`；**不做静默安装**（未签名的包自动替换风险太大），由用户自己下载安装 |
| 12 | 代码签名 | 未签名，SmartScreen 会拦截安装包 |
---

## 五、未实现 — 连接与账号（4 项）

| # | 功能 | 现状 | 缺什么 |
|---|---|---|---|
| 13 | mDNS 自动发现 | 无 | 官方用 `_trim_music._tcp`，发现后地址落 `host:5666`；需 Rust mDNS 扫描 |
| 14 | fnID / 公网中继 | 无 | 需 fnOS 云账号体系 |
| 15 | 访问码（access code） | 无 | 官方有 `access-code-required` 阶段；正则 `/^[a-z\d]{6,32}$/iu` |
| 16 | 多服务器切换 | 无 | 当前单服务器，`session.json` 只存一个 base |

---

## 六、未实现 — 管理与写操作（6 项）

| # | 功能 | 现状 | 服务端端点 |
|---|---|---|---|
| 25 | 刮削 / 校正元数据任务 | 未接入 | 刮削 / 校正的专用触发端点（尚未找到） |
| 26 | 用户管理 | mock（`/user/list` 已验可用，未接 UI） | `/user/list|create|edit|delete` |
| 27 | 共享库管理 | 无 | `/shared-library/*` |
| 28 | 下载到本地 | 未接入 | `/download/track/*` |
| 29 | 歌词下载任务 | 未接入 | 歌词下载触发端点（尚未找到） |
| 30 | 服务器设置（转码 / 缓存 / 队列） | mock | `/settings/server`（已验可用） |

> **写操作裁剪说明**：v1 只接了**歌单**这一类写操作（增删改 + 加曲目，均带失败回滚）。
> 其余写操作未接，避免在缺少幂等与回滚设计时造成数据丢失。

---

## 七、未实现 — 体验与工程（7 项）

| # | 功能 | 现状 | 缺什么 |
|---|---|---|---|
| 31 | 证书固定（严格模式） | 已实现**严格模式**（用户把 fnOS 证书放到 `%APPDATA%\FnTune\server.pem` 即启用严格校验）+ 指纹展示；**自动 TOFU 未实现** | Rust 生态里 reqwest/native-tls 都不暴露对端证书（`peer_certificates` 未公开），自动记录指纹需要 TLS 层自行取证书，只有 OpenSSL 后端的 `openssl` crate 支持而它要求额外运行时 |
| 32 | 失败重试 / 断线重连 | 无 | 需退避重试 + 连接状态机 |
| 33 | 虚拟列表 | 表格已窗口化（±24 行 + 增量挪行）；**网格未做**（`vgrid` 只追加不回收） | 十万级曲库的网格会卡；需窗口化或回收 |
| 34 | 深链 / 协议注册 | 无自定义协议（随 NAS OAuth 一并移除），未做深链解析 | `fnmusic://track/<guid>` 之类的打开链接 |
| 35 | 多语言 | 仅简体中文 | 设计稿 §8 明确其余为占位 |
| 36 | 单实例 | 可开多个实例 | 需单实例锁 + 二次启动提到前台 |
| 37 | 日志查看 / 崩溃上报 | 仅 `probe.log`（无轮转）+ `audit.log`（写操作审计） | 需 `tauri-plugin-log` + 用户可见的反馈入口 |

---

## 八、实施进度

### 已完成

第一批（2026-12-06，解锁核心体验）与第二批（2026-12-06，管理能力与安全加固）均已完成，明细见[第一节](#一已实现并实机验证29-项)。第三批（2026-12-06，剩余功能）未开始。

### 第四批 — 假实现清理（进行中）

2026-12-07 的源码复核发现一批「UI 上看得见、背后没接线」的问题，已修 6 项，剩 6 项。按「用户可见度 × 修复成本」排序：

| # | 项 | 状态 |
|---|---|---|
| 1 | 歌单页恒为空 | ✅ 已修 —— `store.playlists` 未与服务端同步 |
| 2 | 收藏页专辑 tab + 专辑收藏按钮 | ✅ 已修 —— guid 语义错配，改为按 `alId` 聚合 + 逐首收藏 |
| 3 | 移除文件夹死循环 | ✅ 已修 —— `onok` 指回自身 |
| 4 | 假成功写操作（批量收藏 / 存为歌单 / 清空记录） | ✅ 已修 —— 三处只报成功从不落库 |
| 5 | 收藏参数名 bug（`trackGuid` → `trackGUID`） | ✅ 已修 —— 服务端静默失败，收藏实际从未生效 |
| 6 | 文件夹页假目录 | ✅ 已修 —— 改接 `GET /folder-view/list` |
| 7 | 用户管理页 mock | ⬜ 接 `/user/list\|create\|edit\|delete` |
| 8 | 死开关清理（[9.1](#91-死开关--设置项有控件无任何读取方) 16 项） | ⬜ 逐项「接线或隐藏」 |
| 9 | 队列落盘截断 200（`client/net.js:235`） | ⬜ 改全量落盘 |
| 10 | 网格虚拟化（`client/app.js:157`） | ⬜ |
| 11 | 原生 SMTC（`smtc.rs` 未编译） | ⬜ 需解决 `windows` crate 版本并存 |
| 12 | 托盘 / 最小化到托盘 | ⬜ 需 `tauri-plugin-tray-icon` |

各项的代码证据见[第九节](#九假实现与死开关清单2026-12-07-源码复核)。

### 第五批 — 歌曲「更多」菜单做实（2026-12-09，已完成）

范围只限**修好**已有的 9 项菜单，不新增条目、不覆盖多选（批量）场景。逐项现状见[9.5](#95-歌曲更多菜单的假实现2026-12-09-已修)。

| 项 | 结果 |
|---|---|
| 提示条局部重绘 | ✅ `toast()` 立刻出提示（原来只写状态不重绘，等于没有反馈） |
| 真实剪贴板 | ✅ `FN.copyText()`：`execCommand('copy')` 同步执行（在用户手势内），失败再退 `navigator.clipboard` |
| 九项逐项做真 | ✅ 播放 / 下一首播放 / 加入播放列表 / 收藏 / 添加到歌单 / 查看专辑 / 查看歌手 / 歌曲信息 / 复制文件名 |
| 菜单锚点定位 | ✅ 贴着被点的「更多」按钮弹出（原来写死 `760, 220`） |
| 回归测试 | ✅ `client/ctxmenu.test.mjs`（Chromium 3 例）+ `client/net.test.mjs` 新增 6 例 |

> 本批**未改动 Rust 侧**，不需要新增 crates 依赖；真实数据路径依赖 `mapTrack` 已保留的 `alId` / `arIds` / `spec`（`audioSpec`），没有新增服务端端点。

### 第六批 — 交互修补：搜索框清空 / 文件夹目录树（2026-12-09，已完成）

| 项 | 原状 | 现状 |
|---|---|---|
| 搜索框一键清空 | 标题栏搜索框只有「图标 + 输入框 + Ctrl F」，没有任何清空入口，想清空只能全选删除 | 有内容时输入框右侧出现「×」：点一下清词、清掉上一次的结果、作废在途的搜索请求，焦点留在输入框可继续输入 |
| 搜索框光标跳回行首 | 每次重绘都整体重建标题栏 → 搜索框里的 `input` 元素被换掉；新建的 input（用 `value` **属性**渲染）`focus()` 后光标默认落在 **0**，于是打字一停顿（防抖搜索回填结果）光标就弹回行首，在中间插入的字也会被甩到末尾；中文输入法的组字同时被打断 | 标题栏改为「内容快照」重绘（内容没变就不动 DOM），输入框元素不再被换掉；输入框的值 / 焦点态 / 清空按钮改为单独同步（`syncSearchBox`），光标位置原样保留 |
| 文件夹左侧目录树 | 只画「根目录 + 当前目录的下一层」——一钻取到子目录整棵树就塌了，祖先节点消失、展开状态也没了 | 改为按「已加载节点缓存（`store.folderNodes`）+ 展开状态（`store.folderExpanded`）」渲染：钻取时整条祖先链留在树上，节点可单独展开/收起（`folderexp`），切走再切回来展开状态不丢 |
| 「返回上级」 | 靠字符串截断父路径，服务端未必认得（`/shared-library/list` 给的根目录不一定是一级路径） | 改为回到树上真实存在的祖先（`folderParent`）；已在根目录时不再显示该按钮 |

回归：`client/searchclear.test.mjs`（2 个用例：一键清空、光标停顿后不跑回行首）、`client/foldertree.test.mjs`（1 个 Chromium 用例）。

---

## 九、假实现与死开关清单（2026-12-07 源码复核）

前八节列的是「功能缺失」；本节列的是**UI 上看得见、点得动，但背后没有接线**的部分。
判定方式：逐条 grep 消费点，确认设置项是否有读取方、页面是否有真实数据源。

### 9.1 死开关 — 设置项有控件，无任何读取方

| 设置项 | 位置 | 证据 |
|---|---|---|
| 频谱可视化 | `client/app.js:714` | ✅ **2026-12-12 已修**：原是 `Math.sin` 造动画；全项目 `AnalyserNode` 0 命中。现接 WebAudio `AnalyserNode`（见第三节 3） |
| 均衡器 10 段 | `client/app.js:613` | ✅ **2026-12-12 已修**：原只改 `store.set.eqBands` 数字；`AudioContext`/`BiquadFilter` 0 命中。现接 10 段 `BiquadFilterNode` |
| 响度均衡 | `client/app.js:609` | ✅ **2026-12-12 已修**：原 `store.set.loudness` 无读取方。现接 `DynamicsCompressorNode` + 主增益补偿 |
| 频谱配色 | `client/app.js:600` | ✅ **2026-12-12 已修**：原无读取方；现写进 `--spec-c1/--spec-c2` |
| 音频频谱（样式） | `client/app.js:694` | ✅ **2026-12-12 已修**：原无读取方；现映射到 `.spectrum.sp-*` class |
| 转码格式 | `client/app.js:606` | `store.set.trans` 无读取方；转码请求写死 `{codec:'flac', bitrate:256}`（`client/net.js` 的 `startTranscode`） |
| 播放音质 | `client/app.js:93` | `store.set.quality` 仅用于顶栏文字展示，不影响请求 |
| 自动缓存 / 网络切换 | `client/app.js:607` | `autoCache`/`cache` 无读取方 |
| 液态玻璃 / 高级动画 | `client/app.js:597` | CSS 无 `data-glass`/`data-anim` 规则 |
| 频谱配色 | `client/app.js:600` | `store.set.specColor` 无读取方 |
| 界面语言 | `client/app.js:601` | `store.set.lang` 无读取方，无 i18n 框架 |
| 主题「跟随系统」 | `client/app.js:1257` | 只弹 toast；CSS 无 `data-theme=auto`，未接 `prefers-color-scheme` |
| 服务器「转码上限」 | `client/app.js:699` | `store.set.bitrate` 无读取方（同上，转码写死 256） |
| 服务器「缓存目录 / 清理」 | `client/app.js:700` | 纯 `toast` 假反馈 |
| 检查更新 | `client/app.js:633` | ✅ **2026-12-12 已修**：原是纯 `toast`（弹一句「已是最新版本 1.1.19」就完事）。现在真的查 GitHub Releases（Rust 侧 `update_check`），有新版本就显示「下载」按钮 |
| 「复制文件名」 | `client/app.js:816` | ✅ **2026-12-09 已修**：原是纯 `toast`（弹一句「已复制 xxx.flac」就完事，后缀还写死 `.flac`）。现在走 `FN.copyText()`（`document.execCommand('copy')` 同步执行、失败再退 `navigator.clipboard`），文件名取服务端 `audioSpec.path` 的真实文件名，取不到才用「标题 + 容器后缀」推导 |
| 用户「权限」按钮 | `client/app.js:679` | 纯 `toast` |

### 9.2 假数据页 — 页面能渲染，但不是真实数据

| 页面 | 位置 | 问题 |
|---|---|---|
| 歌单页 | `client/net.js`（`hydrate`） | ✅ **2026-12-07 已修**：`hydrate()` 只灌全局 `PLAYLISTS`，从未同步 `store.playlists`，而视图读的是 `store.playlists` → 生产环境歌单页恒为空。修复：hydrate 末尾补 `store.playlists = PLAYLISTS.map(...)` + 回归用例 |
| 文件夹页 | `client/app.js` `VIEWS.folders` | ✅ **2026-12-07 已修**：原用 `store.folders`（`FOLDERS` 的浅拷贝，含 10 个 mock 目录名），且 `refill(FOLDERS, [])` 清的是全局数组、清不到副本 → 生产环境一直显示假目录。改为接服务端 `GET /folder-view/list?parentPath=…`，根路径取自 `GET /shared-library/list`（member 可读；`/app-center/authed-dir/list` 是 admin only） |
| 用户管理页 | `client/data.js:218`、`client/net.js`（`rebuildDerived`） | 数据源是 `USERS` mock；`hydrate()` 后被重置为当前用户单条；`adduser`/`switchuser` 只改内存 |
| 收藏页「专辑」tab | `client/app.js:463` `VIEWS.favorites` | ✅ **2026-12-07 已修**：原用 `store.favs` 匹配**专辑** guid，但 `store.favs` 存的是**曲目** guid → 恒为空。改为按收藏曲目的 `alId` 聚合出专辑（与官方客户端同一语义） |
| 专辑详情「收藏」按钮 | `client/app.js:351` `VIEWS.album` | ✅ **2026-12-07 已修**：原把专辑 guid 当曲目 guid 传给 `/favorite-track/create` → 服务端拒绝。服务端只有**曲目级**收藏（官方客户端的专辑页也没有「收藏专辑」按钮），改为逐首收藏/取消这张专辑下的全部曲目 |
| 移除文件夹 | `client/app.js:1408` `ACT.rmfolder` | ✅ **2026-12-07 已修**：原 `onok` 指回自身 → 确认框套确认框；且该按钮无任何 UI 入口（死代码）。现在只退出当前目录，不动服务端 |
| 关注歌手 | `client/app.js:1204` `ACT.follow` | `store.follow` 仅内存，不落盘、切页即丢 |
| 首页「最近添加 14 张专辑」 | `client/app.js:297` | 硬编码文案与数字 |
| 搜索历史 | `client/app.js:1056` | 仅内存，重启即丢（未进 `settings.json`） |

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
| 托盘 / 最小化到托盘 | `tauri-plugin-tray-icon` 未引入；`client/app.js:1533` 只弹「最小化到托盘」toast |
| 任务栏 JumpList / 代码签名 | 无依赖、无配置 |
| mDNS 发现 / 多服务器切换 / 访问码 / 单实例锁 / 深链解析 / 日志面板 / 多语言 | 无实现（自定义协议已随 NAS OAuth 移除，未做深链解析） |

### 9.4 工程缺口

| 问题 | 证据 |
|---|---|
| 网格未虚拟化 | `client/app.js:157` `vgrid` 只按批追加、不回收；表格式已做（`OVERSCAN`），网格未做 |
| 队列落盘截断 200 首 | `client/net.js:235`；「播放全部」可入队数千首 → 恢复时静默丢尾 |
| 媒体代理整包读入内存 | `src-tauri/src/media.rs:247` `resp.bytes()` 先全量读，再截窗 → 大文件内存峰值仍线性 |
| `probe.log` 无轮转 | `src-tauri/src/api.rs:525` 无限追加 |
| 断线重连 / 退避重试 | 无（`client/net.js:918` 有 `ponytail` 注释自认） |

### 9.5 歌曲「更多」菜单的假实现（✅ 2026-12-09 已修）

歌曲行上的「更多」菜单共 9 项，此前只有 3 项是真的，其余是假实现或静默失效：

| 菜单项 | 原状 | 现状 |
|---|---|---|
| 播放 | ✅ 已是真 | 不变 |
| 下一首播放 | 改了队列但**不重绘**（提示条不出现、抽屉不刷新），且不落盘 | 重绘 + `FN.scheduleSave()` 落盘；当前曲目被点时如实提示「该曲目正在播放」 |
| 加入播放列表 | 同上，只改内存不重绘 | 重绘 + 落盘；已在队列里时说「已在播放列表中」 |
| 收藏 | 文案恒为「收藏」，无成功反馈 | 文案随状态切「收藏 / 取消收藏」，成功/失败都有提示（失败由 `FN.favToggle` 回滚并提示） |
| 添加到歌单… | **整个弹窗崩掉**：`modalHTML` 把所有分支写在一个对象字面量里一次性求值，`addpl` 这种没有 `rows` 的弹窗也会跑 `m.rows.map` → TypeError，弹窗根本弹不出来 | 改为按类型惰性求值（`switch`），弹窗可开，选中歌单后真的写入 |
| 查看专辑 | 传的是专辑**名**，而 `openalbum` 按 id/名在专辑列表里找 → 真实数据下多半打不开；找不到时**静默无反应** | 传服务端专辑 guid（`mapTrack` 保留的 `alId`），列表里没有就直接开页并拉详情；找不到时提示「未找到专辑」 |
| 查看歌手 | 传的是拼好的 `A / B` 名字，`ARTISTS.find(x => x.name === a)` 匹配不到就**静默无反应** | 传歌手 guid（`arIds`），按 guid/名字两路解析；多歌手曲目打开第一位并提示「这首歌曲有 N 位歌手」 |
| 歌曲信息 | 文件路径是编造的 `/nas/music/${歌手}/${标题}.${格式}` | 只写服务端真实字段（`FN.trackInfoRows`）：文件名取 `audioSpec.path`、路径 / 采样率 / 位深 / 码率 / GUID / 入库时间，没有的字段**不写这一行** |
| 复制文件名 | 纯 `toast` 假反馈，后缀写死 `.flac` | 真写系统剪贴板（`FN.copyText`），成功/失败都有提示 |

顺带修掉两个连带问题：

- **提示条不渲染**：`toast()` 只写 `store.toast`、不重绘 → 提示条要等下一次 `render()` 才出现，而「加入播放列表」这类动作根本不重绘，等于没有反馈。改成局部重绘提示条节点（不整页 rerender，不打断滚动与输入）。
- **菜单位置写死**：`ACT.more` 固定 `x: 760, y: 220`，点哪一行的「更多」都从同一处弹出。改成记录被点按钮相对窗口的坐标，菜单渲染出来后按实际宽度右对齐、贴着按钮下方弹出。

回归：`client/ctxmenu.test.mjs`（Chromium，3 个用例，覆盖九项菜单的存在性、锚点定位与逐项真实效果）+ `client/net.test.mjs` 新增 6 个纯函数用例（文件名推导 / 信息行 / 剪贴板）。

---

## 十、服务端接口备忘（基于自有 NAS 实测）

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
| **音乐库根目录** | `GET /shared-library/list` → `{list:[{guid,name,path,…}]}`，`path` 即 folder-view 的根路径（如 `/vol1/media/music`）。**member 账号可读**；`GET /app-center/authed-dir/list` 与 `GET /settings/server` 是 admin only |
| **歌单创建** | `POST /playlist/create` body `{name}` → `{guid,name,coverId,createdAt,updatedAt}`。加曲目 `POST /playlist/add-track {guid,trackGUIDs:[…]}` |
| 详情参数名 | 专辑 `albumGUID`、歌手 `artistGUID`、歌单 `playlistGUID`、风格 `genreGUID`（**全部大写 GUID**） |
| COEP | API 响应带 `cross-origin-embedder-policy: require-corp` → WebView 内直连跨域媒体必被拦，必须走 Rust 代理 |
| Windows scheme | Tauri 2 把自定义 scheme 映射为 `http://<scheme>.localhost`，**不是** `fnmedia://`；写错则 WebView2 完全不请求 |
| HLS 跨域 | hls.js 用 XHR 拉 m3u8/分片 → fnmedia 代理必须返回 `Access-Control-Allow-Origin` 与 OPTIONS 预检响应 |

---

## 十一、当前测试覆盖

| 测试 | 位置 | 数量 |
|---|---|---|
| Rust 单元测试 | `src-tauri/src/{api,media,tls,secret,store,update_core}.rs` | 30（SHA-256 向量、地址归一化、地址拒绝、路径白名单、HLS 文件名白名单、guid 白名单、base 拆分、指纹短格式、DPAPI 往返、密文识别、端点表白名单、四文件原子写与 .bak 回退、旧格式迁移、**版本比较 ×4、发布页链接白名单**等） |
| 前端纯函数测试 | `client/{net,config,lifecycle,playbar,audio}.test.mjs` | 57（地址解析、排序映射、封面前缀、错误码映射、字段映射、媒体 URL、LRC 解析 ×2、**收藏 trackGUID 参数名 ×5、播放历史 trackGUIDs、folder-view 目录解析**、文件名推导 ×2、歌曲信息行 ×2、剪贴板 ×2、**WebAudio 图：建图成功 / 均衡器增益 / 响度参数 / 频谱分箱 / 无分析器返回 null / 建图失败不静音** 等） |
| 浏览器回归（需 Chromium） | `client/{scroll,csp,ctxmenu,ctxkinds,playbar,searchclear,foldertree,login,spectrum,audiosettings,update}.test.mjs` | 28（页面滚动分区；CSP 下封面兜底生效 + 内联 `onerror` 确实被拦；**歌曲「更多」菜单九项齐全 + 锚点定位 + 逐项真实效果 ×3**；**五种右键菜单都能弹出（用户 / 专辑 / 歌手 / 歌单 / 歌曲）×2**；音量悬停数值与播放条溢出；**搜索框一键清空 + 停顿后光标不跑回行首**；**文件夹左树保持层级与展开状态**；**登录页只剩地址 + 用户名 + 密码**；**频谱条真的画出 + 样式与配色生效 + 无分析器时是基线**；**拖动 EQ 滑块 / 切预设 / 开关都会推给图**；**检查更新真的调后端 + 有更新才显示下载按钮 + 24 小时节流**） |
| 端到端自动化 | debug 构建 + `FT_E2E_*` | 登录 → 灌数据 → 播放 → 恢复断言 → 转码 HLS 播放断言 → 目录/歌单写操作自检 |
| 手工验收 | 见 `README.md` | 封面 / 音频 / 转码 / 恢复 / 打包 |

> 前端测试运行：`node --test client/*.test.mjs`（当前 85 项全通过；浏览器用例缺 Chromium 时自动跳过）。
> Rust 测试运行：`cd src-tauri && cargo test`（需 Windows MSVC 环境；CI 的 Windows job 每次都会跑，30 项）。

### 开发注意

前端资源变更需要重新嵌入 exe。**用 `cargo tauri dev` 开发**（CLI 会正确处理 frontendDist 变化）；
若用裸 `cargo build`，需先 `cargo clean -p fntune` 再构建，否则会跑旧资源。

`src-tauri/build.rs` 已 emit `cargo:rerun-if-changed=<client 目录>`，但 cargo 只比对 build script 的**输出哈希**，
因此**逐文件 emit 会导致源码改动被误判为 Fresh**（只 emit 目录本身才对）。
