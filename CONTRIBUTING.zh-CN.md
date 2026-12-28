# 参与 NekoLattice

[English](CONTRIBUTING.md) · [开发环境](docs/dev/DEVELOPMENT.md) · [行为准则](CODE_OF_CONDUCT.md)

修正错别字、翻译和已有问题的复现测试，可以直接提 PR。不确定从哪里开始，可以看 [good first issue](https://github.com/Hisakazu333/NekoLattice/issues?q=is%3Aopen%20is%3Aissue%20label%3A%22good%20first%20issue%22) 和 [help wanted](https://github.com/Hisakazu333/NekoLattice/issues?q=is%3Aopen%20is%3Aissue%20label%3A%22help%20wanted%22)。

## 报告问题

传输问题请写清两台电脑各自的系统、应用版本、连接方式和失败步骤。例如，“Mac 发一个包含 500 个文件的目录到 Windows。传到第 300 个时断网，重新连接后任务一直显示等待接收”。如果能稳定复现，附一个只用临时文件的最小例子。

请先搜索[已有问题](https://github.com/Hisakazu333/NekoLattice/issues)。未公开的漏洞按[安全政策](SECURITY.md)私下报告，公开日志里不要放收件码、密钥、真实路径或用户文件。

## 开始改代码

大范围改界面、引入依赖、变更协议或存储格式、扩大权限、调整跨网行为和发布流程前，请先开 Issue 和维护者确认范围。提案里给一个使用场景，说明旧客户端会怎样、失败后怎么恢复。不要绕开现有协议，也不要默认同步凭据、导入资料包或开放远程操作。

先在 GitHub 上 Fork。把下面的 `YOUR_USERNAME` 和分支名换成自己的。

```sh
git clone https://github.com/YOUR_USERNAME/NekoLattice.git
cd NekoLattice
git remote add upstream https://github.com/Hisakazu333/NekoLattice.git
git fetch upstream
git switch -c fix/transfer-timeout upstream/develop
```

按[开发指南](docs/dev/DEVELOPMENT.md)启动桌面端。[模块索引](docs/dev/MODULES.md)列出了收发、发现、配对和存储的代码位置。修复缺陷时，先写一个能复现原问题的测试。

## 验证

只改文档时，请预览 Markdown，检查链接、示例命令和版本说明，运行 `git diff --check`。其他改动按涉及的模块运行以下检查。

**桌面界面和脚本**

```sh
npm run build
node --test "apps/desktop/test/*.test.*" "scripts/*.test.mjs"
```

界面改动请附截图。原生窗口、文件选择器和拖放在 Tauri 里验证。检查键盘操作、取消、空状态和两种主题。已有源码断言需要跟着交互更新，别删掉它们来绕过失败。

**Rust**

```sh
cargo fmt --all --check
cargo clippy --workspace --all-targets
cargo test --workspace
```

收发改动请分别说明两端结果。协议改动至少跑一次真实 TCP 或 iroh 回环，核对 SHA-256，并覆盖旧版、拒绝、断线和恢复。使用临时目录，别拿自己的配对记录或下载目录做测试。

**依赖与安全**

```sh
npm audit --omit=dev
npm run security:audit
```

## 提交 PR

1. 一个主题用一个分支。用 `git status` 和 `git diff --check` 确认改动，只暂存这次需要的文件。
2. 提交标题采用 [Conventional Commits](https://www.conventionalcommits.org/zh-hans/v1.0.0/)，中英文都可以，例如 `fix(network): 断线重连后恢复下载`。
3. 推送到自己的 Fork。打开 PR 后核对目标为 **Hisakazu333/NekoLattice 的 `develop`**。尚在开发的改动可以先开 Draft。
4. 关联 Issue，写明怎么复现、怎么验证、哪些平台没试过。功能变更更新[功能状态](docs/product/STATUS.md)，涉及下载、安全或平台支持时同步[各语言 README](docs/dev/README_TRANSLATIONS.md)。

日常 PR 默认 squash，合并后删除主题分支。只有发布 PR 从 `develop` 进入 `main`。请勿改写共享分支历史。只有 [@Hisakazu333](https://github.com/Hisakazu333) 能合并上游 PR、管理权限和发布版本。详见[项目治理](GOVERNANCE.md)。

## 贡献来源

参与自愿、无薪，无固定工时，不自动授予仓库写权限。你保留版权，按 [Apache-2.0 第 5 条](LICENSE)提供有权提交的内容，无额外 CLA。请保留第三方许可和署名。

不要提交雇主的私有代码、未授权素材或个人数据。使用代码生成工具时，仍由提交者核查来源、行为和测试结果。维护者可以要求修改、推迟或拒绝变更。
