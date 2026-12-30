# NekoLattice 文档

[English](README.en.md) · [项目首页](../README.zh-CN.md) · [English](../README.md) · [下载](https://github.com/Hisakazu333/NekoLattice/releases)

## 使用桌面端

[在两台电脑之间传文件](guides/transfer.md)（[English](guides/transfer.en.md)）介绍了如何校验安装包、配对和发送文件。找不到另一台电脑时，可以先试试连接码。

- [从 NekoDrop 升级](dev/BRAND_MIGRATION.md)时，可以保留原来的配对和记录。
- 想让另一台电脑直接浏览或编辑文件，可以[共享一个文件夹](dev/REMOTE_WORKSPACE.md)。两端都需要 NekoLattice v0.2.0 或更新版本。
- 要给对方一份带清单的项目副本，请看[发送和撤回资料包](guides/bundles.md)（[English](guides/bundles.en.md)）。

[版本记录](../CHANGELOG.md) · [v0.2.1 发布说明](release-notes/v0.2.1.md) · [v0.2.0 升级说明](release-notes/v0.2.0.md) · [v0.1.1 发布说明](release-notes/v0.1.1.md)

## 参与开发

从[本地开发](dev/DEVELOPMENT.md)开始。遇到问题可以[提交 Issue](https://github.com/Hisakazu333/NekoLattice/issues/new/choose)，未公开的安全问题请[私下报告](../SECURITY.md)。

| 要做的事 | 参考 |
| --- | --- |
| 找代码和测试 | [目录和模块](dev/MODULES.md) · [一次传输经过哪些模块](dev/ARCHITECTURE.md) |
| 修改桌面界面 | [交互原型](prototypes/README.md) · [桌面端约定](../apps/desktop/AGENTS.md) |
| 修改传输或配对协议 | [线格式](dev/PROTOCOL.md) · [发现与连接](dev/modules/DISCOVERY_AND_TRANSPORT.md) · [安全模型](dev/SECURITY.md) |
| 在自己的程序里发文件 | [运行示例](examples/generic-adapter/README.md) · [Adapter 接口](dev/ADAPTER_SPEC.md) · [资料包格式](dev/BUNDLE_SPEC.md) · [样例文件](bundle-samples/) |
| 验证改动 | [大文件测试](testing/LARGE_FILE_TRANSFER_MATRIX.md) · [工作区双机测试](testing/REMOTE_WORKSPACE.md) · [测试记录模板](testing/RESULT_TEMPLATE.md) |
| 提交补丁 | [贡献指南](../CONTRIBUTING.zh-CN.md) · [Contributing](../CONTRIBUTING.md) · [翻译](dev/README_TRANSLATIONS.md) · [项目治理](../GOVERNANCE.md) |

## 版本和设计

[功能状态](product/STATUS.md) 按当前分支记录可用功能和限制。已发布版本以 [Releases](https://github.com/Hisakazu333/NekoLattice/releases) 为准。

- [项目范围](product/PRODUCT.md) · [路线图](product/ROADMAP.md) · [设计讨论](product/VISION.md)
- [2026 年 6 月安装包测试](testing/results/2026-06-12-830e4d8-codex.md) · [2026 年 10 月审计记录](dev/audit-2026-10-03.md)
