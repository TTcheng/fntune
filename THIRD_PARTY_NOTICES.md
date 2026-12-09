# 第三方组件与许可

本项目自身代码以 [Apache License 2.0](LICENSE) 发布。下表列出直接随仓库分发或被构建引入的第三方组件。

## 随仓库分发

| 组件 | 版本 | 许可 | 位置 | 用途 |
|---|---|---|---|---|
| [hls.js](https://github.com/video-dev/hls.js) | 1.7.4 | Apache-2.0 | `client/vendor/hls.light.min.js` | 播放服务端转码出的 fMP4 HLS（DSD / DTS / APE 等浏览器无法直接解码的格式） |
| hls.js 内嵌的 videojs-contrib-hls 衍生代码 | — | Apache-2.0 | 同上 | 见 `client/vendor/HLS_LICENSE.txt` 中的版权声明 |

`client/vendor/HLS_LICENSE.txt` 是 hls.js 随包提供的许可声明（含 video.js / Brightcove 的衍生代码归属）。
Apache License 2.0 全文见仓库根目录的 [LICENSE](LICENSE)。

> 若将来替换或移除 hls.js，请同步更新本文件与 `client/vendor/` 下的许可声明。

## 构建期依赖（不随仓库分发）

| 组件 | 版本 | 许可 | 用途 |
|---|---|---|---|
| [Tauri 2](https://tauri.app/) | 2.x | MIT / Apache-2.0 | 应用外壳、窗口、协议代理 |
| [playwright-core](https://github.com/microsoft/playwright) | 1.55.0 | Apache-2.0 | 仅开发期：设计稿渲染、界面自检、前端浏览器回归测试（`ui/tools/`） |
| Rust 依赖树 | 见 `src-tauri/Cargo.lock` | 各自许可 | `reqwest` / `tokio` / `serde` / `tauri` 等 |

Rust 侧依赖的完整清单与许可可由以下命令生成：

```bash
cargo install cargo-license
cargo license --manifest-path src-tauri/Cargo.toml --format markdown
```

`src-tauri/Cargo.lock` 已提交，依赖版本可复现。

## 非代码素材

- **设计稿与界面实现**：`ui/DESIGN.md` 与 `ui/prototype/` 为本项目自研；视觉与交互**参考**了 [ieaseMusic](https://github.com/) 的公开界面，代码与素材未直接取自其仓库。
- **应用图标**：`ui/icon/icon.svg` 为本项目自行绘制的音符标记（SVG 源文件与构建脚本见 `ui/icon/`）。
- **商标**：飞牛（fnOS）、飞牛音乐、`trim.music` 等名称与标识归其权利人所有。本项目为非官方第三方客户端，与飞牛无隶属、授权或背书关系。
