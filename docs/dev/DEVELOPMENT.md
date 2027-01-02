# 本地开发

[English](DEVELOPMENT.en.md)

所有命令都从仓库根目录运行。改桌面界面和系统交互用 Tauri。只想看收发过程的话，可以直接跑[命令行示例](#在一台电脑上试传文件)，无需启动桌面端。

## 启动桌面端

安装 Rust 稳定版、Node.js 22 LTS 的最新补丁版和 npm。按 [Tauri 2 环境说明](https://v2.tauri.app/start/prerequisites/)准备系统依赖。macOS 需要 Xcode 命令行工具，Windows 需要 MSVC 构建工具和 WebView2。Linux CI 的软件包列表见 [ci.yml](../../.github/workflows/ci.yml)。

```sh
npm ci
npm run tauri dev
```

Tauri 自动启动 Vite 并打开桌面窗口。默认开发地址为 `http://127.0.0.1:1420`。如果启动时报端口被占用，先看是否已经开了另一个开发实例。单独执行 `npm run dev` 只会启动网页，浏览器无法操作本机收件、文件选择器或系统托盘。

调试会写入设备身份、配对记录和传输历史。请使用独立的系统测试账号或隔离环境。测试文件放在临时目录中，不要让开发版和安装版同时使用同一份配置。

### 改一处界面

例如要改「选择文件」按钮，先看 [SendColumn.tsx](../../apps/desktop/src/pages/device/SendColumn.tsx)。追踪点击行为时，从 [shell/actions.ts](../../apps/desktop/src/shell/actions.ts) 进入 [context/composer.ts](../../apps/desktop/src/context/composer.ts)。系统选择器由 [path_dialog.rs](../../apps/desktop/src-tauri/src/commands/path_dialog.rs) 打开。选完文件后核对「新传输」中的附件和目标，点「发送」才会提交。取消选择不应改变已有草稿。

界面结构和颜色对照[交互原型](../prototypes/README.md)。新文案在 `t()` 中使用简体中文原文，并补齐其他语言。详情见[桌面约定](../../apps/desktop/AGENTS.md)和[模块索引](MODULES.md)。

## 在一台电脑上试传文件

下面的测试只监听本机回环地址。命令行接收器会自动接收一笔传输后退出，请使用空目录，别把它当成带人工确认的桌面收件服务。

先查看文件清单，记下 `LICENSE` 的大小和 SHA-256。

```sh
cargo run --locked -p nekolattice-sidecar -- plan LICENSE
```

在第一个终端创建空目录并开始接收。若目录已存在，换个新名字。

```sh
mkdir lattice-test-inbox
cargo run --locked -p nekolattice-sidecar -- receive 127.0.0.1:0 lattice-test-inbox
```

端口 `0` 表示由系统分配。找到输出中的 `listening=127.0.0.1:…`。在第二个终端把下面的 `49152` 换成实际端口。

```sh
cargo run --locked -p nekolattice-sidecar -- send 127.0.0.1:49152 LICENSE --limit 1024
```

接收端应显示 `received files=1` 和 `verified=true`。核对输出中的摘要与 `plan` 一致。再次运行接收命令可测试文本发送。把下面的 `CONNECTION_CODE` 换成新输出中 `code=` 后的完整内容，保留引号。

```sh
cargo run --locked -p nekolattice-sidecar -- text "CONNECTION_CODE" "hello from NekoLattice"
```

`send` 和 `text` 的 `--limit` 按 KB/s 计，默认或 0 表示不限速。文本上限 2 MiB，sidecar 发送结束后会清理暂存文件。

### 测试跨网连接

```sh
cargo run --locked -p nekolattice-sidecar -- receive-iroh lattice-test-inbox
```

这个命令自动创建目标目录，打印 iroh 收件码，处理一次连接后退出。它拒绝配对请求，收到文件时没有逐笔确认界面，只适合受控测试。默认使用直连。加 `--relay` 会启用 n0 公共中继，中继转发密文，可见 IP 地址和连接时间等元数据。

指定 `--relay` 后，命令行最多等待 5 秒获取中继地址。超时后会报错退出，不会打印收件码。

验证桌面端的跨网收件码时，请用两个独立的桌面实例。命令行的 `receive-iroh` 不处理桌面端的加密会话握手。

使用 iroh 收件码发送时，命令行会等到 QUIC 确认收到数据后再退出。旧版接收端可能在发出确认前退出，导致发送端报连接丢失。重试前请查看接收端每个文件的 `verified=true`。

## 运行检查

前端和脚本测试使用带引号的文件模式。Node 25 不能把测试目录直接当参数。

```sh
npm run build
node --test "apps/desktop/test/*.test.*" "scripts/*.test.mjs"
```

本机装有 Chrome 和 Python 的 `playwright` 包时，可在 `npm run build` 之后运行桌面交互测试。

```sh
python3 apps/desktop/test/browser/check_desktop.py
python3 apps/desktop/test/browser/check_activity.py
python3 apps/desktop/test/browser/check_imports.py
python3 apps/desktop/test/browser/check_recovery.py
```

这些脚本从 `apps/desktop/dist` 读取页面，用独立样本模拟 Tauri 命令。它们不会读取本机配对列表或向设备发送文件。

- `check_desktop.py` 覆盖发送清单、资料包、收件码、记录、共享开关和快捷键。在 940 × 640 的窗口中切换十种语言，重新载入并检查控件宽度。
- `check_activity.py` 检查请求展开、配对核对、授权码重填、传输操作和队列计数。还会在不同记录条数下检查设备页布局，并打开 HTML 原型核对同一组操作。
- `check_imports.py` 检查冲突处理、暂存副本的删除与取消、导入目录、撤回确认，以及确认期间文件变化或消失的情况。它还会在十种语言下检查按钮和提示。
- `check_recovery.py` 检查手动和自动复制文字、只读授权、保存失败后保留草稿，以及版本冲突后的人工确认。复制只写入测试页面内的数组。

原生文件选择器、系统剪贴板、拖放和真实收发仍需在 Tauri 里验证。

Rust 检查覆盖整个工作区。

```sh
cargo fmt --all --check
cargo clippy --workspace --all-targets
cargo test --workspace
```

涉及协议或网络时，保留两端测试结果和文件摘要。[大文件测试](../testing/LARGE_FILE_TRANSFER_MATRIX.md)覆盖真机收发。[工作区测试](../testing/REMOTE_WORKSPACE.md)包含分设备授权、断线续传和可选的 Docker 用例。

依赖检查需要网络访问。

```sh
npm audit --omit=dev
npm run security:audit
```

单独修改文档时，核对链接、命令和版本号，预览渲染结果，再运行 `git diff --check`。提 PR 前请读[贡献指南](../../CONTRIBUTING.zh-CN.md)。

## 本地打包

| 目标 | 命令 |
| --- | --- |
| macOS 应用 | `npm run package:desktop` |
| macOS 安装镜像 | `npm run package:desktop -- --dmg` |
| Windows NSIS | `npm run package:windows -- -Bundles nsis` |
| Windows NSIS 和 MSI | `npm run package:windows` |

在对应系统上打包。脚本把本次结果放到 `release/desktop/` 下按时间命名的目录。macOS 的 `--dmg` 模式会移除构建目录里重复的 `.app` 副本。Windows 参数见 [package-windows.ps1](../../scripts/package-windows.ps1)。

本地构建不会创建 GitHub Release。发布前由所有者更新 `Cargo.toml`、`apps/desktop/src-tauri/tauri.conf.json` 和 `apps/desktop/package.json`，补充[更新日志](../../CHANGELOG.md)及中英文[发布说明](../release-notes/)，核对版本、提交、测试平台、安装包和 SHA-256。分支规则见[项目治理](../../GOVERNANCE.md)。

打标签前，在仓库根目录用实际版本代替下面的示例。第一条命令核对桌面端、锁文件、Rust 各包版本与发布说明。若已有三份安装包，把它们单独放在一个目录中，再用第二条命令检查文件名和大小。

```sh
node scripts/check-release.mjs v0.2.1
node scripts/check-release.mjs v0.2.1 ./installers
```

[发布工作流](../../.github/workflows/release.yml)在生成 `SHA256SUMS.txt` 前运行同一检查。缺少说明、版本不符、缺包、文件为空或混入其他文件都会中止发布。检查通过后仍要在目标系统上试装。
