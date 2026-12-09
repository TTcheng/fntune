# 贡献指南

感谢参与。本项目是面向 fnOS（飞牛）音乐服务的**非官方** Windows 桌面客户端 —— 任何涉及该私有接口的改动，请先读 [README 的「许可与合规」](README.md#许可与合规)。

## 开发环境

| 依赖 | 版本 | 说明 |
|---|---|---|
| Rust | stable-x86_64-pc-windows-msvc | `rustup default stable-x86_64-pc-windows-msvc` |
| MSVC | VS 2022 Build Tools（C++ 工作负载 + Windows SDK） | 链接 Rust 标准库所需 |
| WebView2 | Evergreen Runtime | Windows 11 自带 |
| Node.js | 24+ | 仅用于前端测试与设计工具 |

```powershell
.\dev.ps1            # 调试运行（cargo tauri dev）
.\build.ps1          # release 打包 → dist\
```

> ⚠️ 必须用 `cargo tauri dev` / `dev.ps1`，不要用裸 `cargo build`：前端资源在编译期嵌入 exe，
> 裸 `cargo build` 不会感知 `client/` 的变化，会跑旧资源（必须用时先 `cargo clean -p fntune`）。

## 测试

```powershell
node --test client/*.test.mjs       # 前端
cd src-tauri && cargo test          # Rust
```

前端用例中 `scroll` / `csp` / `ctxmenu` / `playbar` / `searchclear` / `foldertree` 需要 Chromium：

```bash
cd ui/tools && npm install && npx playwright-core install chromium
```

缺浏览器时这些用例会**自动跳过**；设置 `FNTUNE_REQUIRE_BROWSER=1` 可让缺浏览器直接报错（CI 里用这个）。

CI（GitHub Actions）会跑 Linux 前端 + Windows Rust 两组；提 PR 前请确保本地两组都过。

## 代码约定

沿用现有风格，改动时保持一致：

- **前端零构建**：`client/` 下是静态文件，不引入打包器、不引入 npm 运行时依赖。`data.js → net.js → app.js` 按此顺序加载，都是经典脚本（不是 ES module），靠全局作用域协作。
- **注释与界面文案用中文**，标识符用英文。
- **状态集中在 `store`**，视图是 `VIEWS[route]()` 纯函数；改动状态后调用 `rerender()`。
- **Rust 侧**：`client/` 与 `src-tauri/` 之间只经 Tauri `invoke` 通信；`src-tauri/src/api.rs` 的 `ENDPOINTS` 是服务端端点白名单，新增端点必须登记。
- 前端若有依赖服务端返回值的逻辑，先在 `client/net.test.mjs` 里补纯函数用例再改实现。

## 提交与 PR

- 提交信息用英文祈使句，首行不超过 72 字符，正文说明**为什么**改而不是改了什么。
- 一个 PR 只做一件事；UI 改动请附截图（明暗各一）。
- 涉及接口的改动请在正文写明：请求路径、参数名、验证方式。参数名大小写敏感，写错时服务端会**静默**返回 `100001 unknown error`，不报错但功能不生效。

## 发布

版本号只有两处要改，且必须一致：`src-tauri/Cargo.toml` 的 `version` 与 `src-tauri/tauri.conf.json` 的 `version`。

```bash
# 1. 改版本号 → 2. 提交 → 3. 打 tag（tag 就是版本号，必须 v 前缀）
git commit -am "Release 0.1.0"
git tag v0.1.0
git push origin main --tags
```

推上 tag 后 GitHub Actions 的 **Release** 工作流会在 Windows runner 上编译 Tauri、
打 NSIS 安装包并发布到 Releases 页。Release 工作流会先核对 tag 与两个版本号是否一致，
对不上直接失败。

本地想跑一遍打包（需要 Windows + Visual Studio Build Tools + Rust）：

```powershell
npm ci
npm run tauri build
```

## 行为准则

参与即表示同意 [行为准则](CODE_OF_CONDUCT.md)。
