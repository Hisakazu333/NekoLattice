# NekoLattice

[English](README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [Русский](README.ru.md) · [Español](README.es.md) · [Português (Brasil)](README.pt-BR.md)

在 Mac 和 Windows 电脑之间传文件、文件夹和文字。两台电脑连着同一个局域网就能用，无需注册账号或先把文件上传到云盘。

[下载安装包](https://github.com/Hisakazu333/NekoLattice/releases) · [使用指南](docs/guides/transfer.md) · [更新日志](CHANGELOG.md) · [参与贡献](CONTRIBUTING.zh-CN.md)

## 安装

[v0.1.1](https://github.com/Hisakazu333/NekoLattice/releases/tag/v0.1.1) 发布时项目还叫 **NekoDrop**。两台电脑各装一份，按各自的系统选文件。

| 电脑 | 安装包 |
| --- | --- |
| Mac，Apple 芯片 | `NekoDrop_0.1.1_aarch64.dmg` |
| Mac，Intel 处理器 | `NekoDrop_0.1.1_x64.dmg` |
| Windows 10 / 11，x64 | `NekoDrop_0.1.1_x64-setup.exe` |

> [!CAUTION]
> 只从本仓库的 [GitHub Releases](https://github.com/Hisakazu333/NekoLattice/releases) 下载。v0.1.1 安装包未签名，安装前请对照同一版本的 `SHA256SUMS.txt` [核对文件](docs/guides/transfer.md#校验安装包)。
> `neko-drop[.]com` 是仿冒站点，请勿运行它提供的程序或绕过系统警告。详见 [#270](https://github.com/Hisakazu333/NekoLattice/issues/270)。

## 传第一个文件

1. 在两台电脑上打开应用，开启收件。先在接收方确认文件保存到哪里。
2. 在发送方选中另一台电脑，发起配对。两边显示的配对码一致时再接受。
3. 把文件拖到对方的设备名上。在接收方核对文件名和大小，点接收。

找不到设备时，让对方在设置里复制**连接码**，在你的电脑上选「通过连接码发送」。开发版把连接码叫作「收件码」。它只用于连接，不能代替配对。

两台电脑不在同一网络时，在接收方开启跨网收件，私下把跨网收件码发给对方。若使用 n0 公共中继，中继只转发密文，但能看到 IP 地址和连接时间等元数据。

## 源码版

![在 Work Mac 上选择 Studio PC，投递区可以拖入文件或粘贴文字](docs/assets/desktop/zh-CN.png)

上图是开发版，设备和文件夹为示例。图中的 `Design` 是 Studio PC 单独授权的文件夹。只想发文件的话，无需开启共享。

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
