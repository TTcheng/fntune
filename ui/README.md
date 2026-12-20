# 飞牛音乐 桌面客户端 · UI 设计

Windows 11 桌面客户端设计稿。视觉与交互参考 [ieaseMusic](https://github.com/)，功能面取自飞牛音乐 Web 端 v1.1.19。

| 文档 | 内容 |
|---|---|
| [DESIGN.md](DESIGN.md) | **设计规范的唯一事实来源**：令牌 / 组件 / 交互 / 验收标准 |
| [prototype/README.md](prototype/README.md) | 原型怎么跑、屏清单、已实现的交互 |
| [prototype/screens.json](prototype/screens.json) | 26 屏名称与标题（机器可读，渲染脚本读它） |

## 目录

```
ui/
├── DESIGN.md          设计说明
├── prototype/         可交互原型 + 26 屏设计图
│   ├── index.html     双击即开，无网络、无构建
│   ├── app.js  data.js  screens.json
│   ├── png/           26 张 2880×1800 + 00-overview.png 总览（不入库，需本地渲染）
│   └── README.md
├── icon/              应用图标源文件 icon.svg 与构建脚本
├── refs/              参考素材（iease 截图 / 飞牛 i18n / Web 端截图）
└── tools/             render / audit / smoke 脚本
```

## 快速开始

```bash
# 跑原型
open ui/prototype/index.html          # 浏览器里直接打开

# 重新渲染设计图（需 NAS 上有 playwright-core）
cd ui/tools && npm i && npx playwright-core install chromium
node render.mjs          # 26 屏 → prototype/png/（需先渲染，png 不入库）
open ui/prototype/png/00-overview.png   # 渲染后看总览图
node audit.mjs           # 自检：越界元素 + 文字截断
node smoke.mjs '["01-home-dark"]'   # 交互冒烟
python3 overview.py      # 重建总览图
node screenshots.mjs     # 为 README 生成产品截图（真实实现，mock 数据）
node demo.mjs            # 录制 README 顶部的演示动图（需 ffmpeg 转 gif）
```

## 范围

内容为虚构 mock 数据，不接入真实曲库；仅 Windows 11 窗口外框；原型界面语言仅简体中文（生产客户端已支持简体中文 / 繁體中文 / English）。交付的是视觉与交互规范，不含实现代码 —— 实现见仓库根目录的 [README.md](../README.md) 与 [FEATURES.md](../FEATURES.md)。
