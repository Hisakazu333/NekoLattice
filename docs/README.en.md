# NekoLattice documentation

[简体中文](README.md) · [Project home](../README.md) · [Downloads](https://github.com/Hisakazu333/NekoLattice/releases)

## Using the desktop app

[Send a file between two computers](guides/transfer.en.md) ([简体中文](guides/transfer.md)) covers installer verification, pairing and transfers. If discovery fails on your LAN, try a receive code first.

- [Upgrading from NekoDrop](dev/BRAND_MIGRATION.en.md) ([简体中文](dev/BRAND_MIGRATION.md)) preserves existing pairings and history.
- To browse or edit files on another paired computer, see [Share a folder](dev/REMOTE_WORKSPACE.en.md) ([简体中文](dev/REMOTE_WORKSPACE.md)). Both ends need NekoLattice v0.2.0 or newer.
- To send a verifiable project copy with a manifest and rollback support, see [Send and undo bundles](guides/bundles.en.md) ([简体中文](guides/bundles.md)).

[Changelog](../CHANGELOG.md) · [v0.2.1 release notes](release-notes/v0.2.1.md) · [v0.2.0 upgrade notes](release-notes/v0.2.0.md) · [v0.1.1 release notes](release-notes/v0.1.1.md)

## Contributing & development

Start with [Local development](dev/DEVELOPMENT.en.md) ([简体中文](dev/DEVELOPMENT.md)). Report bugs in [Issues](https://github.com/Hisakazu333/NekoLattice/issues/new/choose) and undisclosed vulnerabilities privately via [SECURITY.md](../SECURITY.md).

| Task | Reference |
| --- | --- |
| Find code and tests | [Code map](dev/MODULES.md) · [How a transfer works](dev/ARCHITECTURE.md) |
| Change the desktop UI | [Desktop prototype](prototypes/README.en.md) · [Desktop conventions](../apps/desktop/AGENTS.md) |
| Change transfer or pairing protocols | [Wire protocol](dev/PROTOCOL.md) · [Discovery & transport](dev/modules/DISCOVERY_AND_TRANSPORT.en.md) · [Security model](dev/SECURITY.md) |
| Integrate from another local app | [Runnable sample](examples/generic-adapter/README.en.md) · [Local Bridge API](dev/ADAPTER_SPEC.en.md) · [Bundle spec](dev/BUNDLE_SPEC.en.md) · [Samples](bundle-samples/) |
| Verify changes | [Large-file matrix](testing/LARGE_FILE_TRANSFER_MATRIX.md) · [Remote workspace tests](testing/REMOTE_WORKSPACE.en.md) · [Result template](testing/RESULT_TEMPLATE.md) |
| Submit a pull request | [Contributing](../CONTRIBUTING.md) · [贡献指南](../CONTRIBUTING.zh-CN.md) · [README translations](dev/README_TRANSLATIONS.md) · [Governance](../GOVERNANCE.md) |

## Status & plans

[Current status](product/STATUS.en.md) ([简体中文](product/STATUS.md)) tracks shipped capabilities and limits on the active branch. Published installers are listed on [Releases](https://github.com/Hisakazu333/NekoLattice/releases).

- [Product definition](product/PRODUCT.en.md) · [Roadmap](product/ROADMAP.en.md) · [Vision](product/VISION.en.md)
- [June 2026 build record](testing/results/2026-06-12-830e4d8-codex.md) · [October 2026 desktop audit (ZH)](dev/audit-2026-10-03.md)
