# NekoLattice

[English](README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [Русский](README.ru.md) · [Español](README.es.md) · [Português (Brasil)](README.pt-BR.md)

在 Mac 和 Windows 电脑之间传文件、文件夹和文字。两台电脑连着同一个局域网就能用，无需注册账号或先把文件上传到云盘。

[下载安装包](https://github.com/Hisakazu333/NekoLattice/releases) · [使用指南](docs/guides/transfer.md) · [更新日志](CHANGELOG.md) · [参与贡献](CONTRIBUTING.zh-CN.md)

## 安装

[v0.1.1](https://github.com/Hisakazu333/NekoLattice/releases/tag/v0.1.1) 发布时项目还叫 **NekoDrop**。请按两台电脑各自的系统下载安装包。

| 电脑 | 安装包 |
| --- | --- |
| Mac，Apple 芯片 | `NekoDrop_0.1.1_aarch64.dmg` |
| Mac，Intel 处理器 | `NekoDrop_0.1.1_x64.dmg` |
| Windows 10 / 11，x64 | `NekoDrop_0.1.1_x64-setup.exe` |

> [!CAUTION]
> 只从本仓库的 [GitHub Releases](https://github.com/Hisakazu333/NekoLattice/releases) 下载。v0.1.1 安装包未签名，安装前请对照同一版本的 `SHA256SUMS.txt` [核对文件](docs/guides/transfer.md#校验安装包)。
> `neko-drop[.]com` 是仿冒站点，请勿运行它提供的程序或绕过系统警告。详见 [#270](https://github.com/Hisakazu333/NekoLattice/issues/270)。

NekoDrop v0.1.1 不会自动检查更新。换用 NekoLattice 前，请先看 [v0.2.0 升级说明](docs/release-notes/v0.2.0.md#从-nekodrop-升级)。

## 传第一个文件

1. 两台电脑连上同一个局域网。在接收方打开收件，从「设置」复制**局域网连接码**，私下发给对方。
2. 在发送方点「通过连接码发送」，粘贴连接码，选择文件。v0.1.1 会优先使用已选设备。把鼠标停在发送按钮上，确认提示为「通过连接码发送」再点。
3. 在接收方核对发送者、文件名和大小，点「接收」。传完后，在设置里的接收目录查看文件。

连接码不会让两台电脑自动配对。已经配对的电脑可以直接把文件拖到侧栏的设备名上。

跨网发送时，接收方要先开启跨网收件，改用跨网连接码。即使接收方选了直连，v0.1.1 发送方仍可能联系 n0。公共中继只转发密文，但能看到 IP 地址和连接时间。

## 源码版

![在 Work Mac 上选择 Studio PC，投递区可以拖入文件或粘贴文字](docs/assets/desktop/zh-CN.png)

上图是开发版，设备和文件夹为示例。图中的 `Design` 是 Studio PC 单独授权的文件夹。只想发文件的话，无需开启共享。

按 `⌘N` 或 `Ctrl+N`，可以[把说明和文件一起发出去](docs/guides/transfer.md#把说明和文件一起发出去)。点工具栏的「收件栏」，切到其他页面也能处理来件、查看进度。

[远程工作区](docs/dev/REMOTE_WORKSPACE.md) 仍在试验，只能在局域网使用。共享方选择文件夹，逐台设备授权。默认只读，退出共享端应用后失效。隔离终端需要另行批准。

### 从源码运行

安装 Rust 稳定版、Node.js 22 LTS 的最新补丁版和 [Tauri 2 所需的系统组件](https://v2.tauri.app/start/prerequisites/)。在仓库根目录执行以下命令。

```sh
npm ci
npm run tauri dev
```

[开发指南](docs/dev/DEVELOPMENT.md) 包括构建、测试和打包命令。要在自己的程序里发送资料包，可以从 [Local Bridge 示例](docs/examples/generic-adapter/) 开始。

## 反馈与贡献

- [报告问题](https://github.com/Hisakazu333/NekoLattice/issues/new/choose)时写明系统、版本、操作步骤和实际结果。未公开的安全问题请[私下报告](SECURITY.md)。
- 代码和文档改动请从 `develop` 拉分支，向 `develop` 提交 PR。见[贡献指南](CONTRIBUTING.zh-CN.md)。

[文档目录](docs/README.md) · [功能状态](docs/product/STATUS.md) · [Apache-2.0](LICENSE) · [第三方许可](THIRD_PARTY_NOTICES.md)
