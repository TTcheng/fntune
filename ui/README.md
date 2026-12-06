# 飞牛音乐 桌面客户端 · UI 设计

Windows 11 桌面客户端设计稿。视觉与交互参考 [ieaseMusic](https://github.com/)，功能面取自飞牛音乐 Web 端 v1.1.19。

**完整规范见 [DESIGN.md](DESIGN.md)。**

## 目录

```
ui/
├── DESIGN.md      设计说明（令牌 / 组件 / 交互 / 验收标准）
├── prototype/     可交互原型 + 26 屏设计图
│   ├── index.html  双击即开，无网络、无构建
│   ├── app.js  data.js  screens.json
│   └── png/        26 张 2880×1800 + 00-overview.png 总览
├── refs/          参考素材（iease 截图 / 飞牛 i18n / Web 端截图）
└── tools/         render / audit / smoke 脚本
```

## 快速开始

```bash
# 看设计图
open ui/prototype/png/00-overview.png

# 跑原型
open ui/prototype/index.html          # 浏览器里直接打开
# 或本地起服务
cd ui/prototype && python3 -m http.server 8000

# 重新渲染设计图（需 NAS 上有 playwright-core）
cd ui/tools && npm i && npx playwright-core install chromium
node render.mjs          # 26 屏 → prototype/png/
node audit.mjs           # 自检：越界元素 + 文字截断
node smoke.mjs '["01-home-dark"]'   # 交互冒烟
python3 overview.py      # 重建总览图
```

## 屏幕（26 屏）

| 屏 | 内容 |
|---|---|
| 00-design-system | 配色、字体阶梯、间距圆角、图标库、组件状态 |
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

- **导航**：侧栏 16 个入口真实切页并高亮；`#` 后改屏名跳设计屏
- **播放**：播放/暂停、上下首、四种模式、进度与音量拖拽、队列增删改序、存为歌单
- **曲目行**：单击播放、收藏、右键菜单（下一首播放 / 入队 / 加歌单 / 下载 / 信息）
- **多选**：5 个列表页可勾选，底部批量条播放 / 入队 / 收藏 / 加歌单 / 下载
- **浮层**：命令面板（Ctrl+K）、播放列表抽屉（Ctrl+P）、任务面板、沉浸播放页（L）、登录页、恢复播放弹窗
- **设置全可改**：主题明暗、5 种主题色、液态玻璃、频谱样式、均衡器预设与逐段拖拽、歌词提前/延后/字号/翻译、音质与转码、缓存策略
- **任务**：扫描 / 刮削 / 校正 / 索引 / 歌词下载进任务面板并实时推进
- **快捷键**：Esc 逐层关闭、Space 播放、←/→ 切歌、F 收藏、M 静音、Ctrl+F / Ctrl+, / Ctrl+K / Ctrl+P

## 范围

内容为虚构 mock 数据，不接入真实曲库；仅 Windows 11 窗口外框；界面语言仅简体中文；交付的是视觉与交互规范，不含 Electron/Tauri 实现代码。
