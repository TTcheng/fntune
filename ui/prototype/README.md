# 飞牛音乐 桌面客户端 · 交互原型

> 完整设计规范见上级目录 [../DESIGN.md](../DESIGN.md)，项目索引见 [../README.md](../README.md)。

Windows 11 桌面客户端设计稿，交互与视觉参考 ieaseMusic，功能面取自飞牛音乐 Web 端 v1.1.19。

## 文件

- `png/00-overview.png` — 全部 26 屏缩略总览
- `png/*.png` — 单屏设计图，2880×1800（1440×900 窗口 @2x）
- `index.html` + `app.js` + `data.js` — 可交互原型，双击 `index.html` 即可打开，无网络、无外部资源、无构建依赖

## 屏幕（26 屏）

| 屏 | 内容 |
|---|---|
| 00-design-system | 配色、字号阶梯、间距圆角、组件、图标库 |
| 01-home-dark | 首页：漫游 / 收藏 / 最近播放 / 最近添加 |
| 02-library-songs | 音乐库：筛选、多选批量操作 |
| 03-albums | 专辑墙（网格 / 列表切换） |
| 04-album-detail | 专辑详情：整轨 CUE 识别提示、Hi-Res 角标 |
| 05-artist-detail | 歌手详情：歌曲 / 专辑 / 简介 |
| 06-playlist-detail | 歌单详情 |
| 07-folders | 文件夹视图：目录树 + 面包屑 |
| 08-search | 搜索：歌曲 / 专辑 / 歌手 / 歌单四类结果 + 搜索历史 |
| 09-command-palette | 命令面板 Ctrl+K |
| 10-player-lyrics | 沉浸播放页：封面 + 歌词 + 频谱 |
| 11-player-queue | 播放列表滑板：待播放 / 已播放 / 重新排序 |
| 12-settings | 设置：外观 / 播放 / 歌词 / 音乐库 / 关于 |
| 13-tasks-panel | 后台任务：扫描 / 刮削 / 下载歌词 / 校正 |
| 14-login | 登录：NAS 账号 / 独立账号，四种连接方式 |
| 15-home-light | 首页亮色 |
| 16-player-light | 沉浸播放页亮色 |
| 17-restore-modal | 恢复上次播放状态 |
| 18-artists | 歌手列表 |
| 19-genres | 风格列表 |
| 20-favorites | 我的收藏（歌曲 / 专辑） |
| 21-playlists | 歌单列表 |
| 22-recent | 最近播放（全部 / 今天 / 昨天 / 本周） |
| 23-musicset | 音乐库管理：扫描 / 刮削 / 索引 / 下载目录 |
| 24-users | 用户管理：登录态 / 权限 / 独立账号开关 |
| 25-srvset | 服务器设置：连接方式 / 转码 / 缓存 / 任务队列 |

## 原型已实现的交互

原型不是静态稿，以下均可实际操作：

- **导航**：侧栏 16 个入口真实切换页面并高亮；`#` 后改屏名可直接跳设计屏
- **播放**：播放/暂停、上一首/下一首、四种播放模式、进度条与音量条拖拽、队列增删改序、播放列表存为歌单
- **歌曲行**：单击播放、收藏、右键菜单（播放 / 下一首播放 / 加入队列 / 添加到歌单 / 下载 / 信息）
- **多选**：音乐库、专辑、歌单、收藏、搜索结果支持勾选，底部批量条可播放 / 入队 / 收藏 / 加歌单 / 下载
- **浮层**：命令面板（Ctrl+K，方向键 + Enter）、播放列表抽屉（Ctrl+P）、任务面板、沉浸播放页（L）、登录页、恢复播放状态弹窗
- **设置**：主题暗/亮、6 种主题色、液态玻璃、高级动画、频谱样式、均衡器预设与逐段拖拽、歌词提前/延后/字号/翻译、音质与转码、缓存策略
- **右键菜单 / Toast / 快捷键**：Esc 逐层关闭、Space 播放、←/→ 切歌、F 收藏、M 静音、Ctrl+F / Ctrl+, / Ctrl+K / Ctrl+P
- **任务**：扫描、刮削、校正、索引、歌词下载会进任务面板并实时推进进度

## 重新渲染

```
cd ../tools && npm i && npx playwright-core install chromium
node render.mjs          # 全部屏 → prototype/png/
node audit.mjs           # 自检：越界与文字截断
node smoke.mjs '["01-home-dark"]'   # 交互冒烟：抽查按钮是否真的改变状态
python3 overview.py      # 生成 png/00-overview.png
```

## 范围

内容为虚构 mock 数据，不接入真实曲库；仅 Windows 11 窗口外框；界面语言仅简体中文；交付的是视觉与交互规范，不含 Electron/Tauri 实现代码。
