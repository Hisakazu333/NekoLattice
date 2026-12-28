# NekoLattice

[English](README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [Русский](README.ru.md) · [Español](README.es.md) · [Português (Brasil)](README.pt-BR.md)

Send files, folders and text between Macs and Windows PCs. On a local network, the computers transfer files directly. You don't need an account or a cloud drive.

[Download](https://github.com/Hisakazu333/NekoLattice/releases) · [Transfer guide](docs/guides/transfer.en.md) · [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md)

## Install

Install [v0.1.1](https://github.com/Hisakazu333/NekoLattice/releases/tag/v0.1.1) on both computers. This release still uses the name **NekoDrop** and has a Simplified Chinese interface.

| Computer | Installer |
| --- | --- |
| Mac with Apple silicon | `NekoDrop_0.1.1_aarch64.dmg` |
| Mac with an Intel processor | `NekoDrop_0.1.1_x64.dmg` |
| Windows 10 or 11, x64 | `NekoDrop_0.1.1_x64-setup.exe` |

> [!CAUTION]
> Download only from this repository's [GitHub Releases](https://github.com/Hisakazu333/NekoLattice/releases). The v0.1.1 installers are unsigned. [Check the file](docs/guides/transfer.en.md#verify-the-installer) against `SHA256SUMS.txt` from the same release.
> Avoid `neko-drop[.]com`. [Issue #270](https://github.com/Hisakazu333/NekoLattice/issues/270) reports an impersonation site distributing an unverified installer. Don't run it or bypass OS warnings.

NekoDrop v0.1.1 does not check for updates. Read the [v0.2.0 upgrade notes](docs/release-notes/v0.2.0.md#upgrading-from-nekodrop) before switching to NekoLattice.

## Send a file

1. Connect both computers to the same local network. On the receiver, turn on receiving and copy the LAN connection code (局域网连接码) from Settings (设置). Share it privately.
2. On the sender, choose **通过连接码发送** (send by code), paste the code and pick a file. In v0.1.1 a selected device takes priority over the code. Hover over Send and proceed only if the tooltip says **通过连接码发送**.
3. Check the sender, filename and size on the receiver, then click **接收** (accept). Settings shows the destination folder.

Using a code doesn't pair the computers. If they're already paired, you can drop a file on the other computer's name in the sidebar.

On different networks, turn on cross-network receiving and use the receiver's cross-network code. A v0.1.1 sender may contact n0 even when the receiver selects direct mode. Public relays forward ciphertext and can see IP addresses and connection times.

## In the development build

![Work Mac showing the drop target and shared folder for Studio PC](docs/assets/desktop/en.png)

This screenshot uses example devices. Studio PC has granted Work Mac access to the `Design` folder. You can send files without sharing a folder.

Press `⌘N` or `Ctrl+N` to [send a note with your files](docs/guides/transfer.en.md#send-a-note-with-your-files). Choose **Receive panel** in the toolbar to keep incoming requests and progress visible as you switch pages.

The experimental [remote workspace](docs/dev/REMOTE_WORKSPACE.md) works on the LAN. The host chooses a folder and grants access to each device separately. By default, access is read-only and ends when the host quits the app. An isolated terminal requires separate approval.

### Run from source

Install stable Rust, an up-to-date Node.js 22 LTS release and the [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/) for your OS. From the repository root, run

```sh
npm ci
npm run tauri dev
```

See the [development guide](docs/dev/DEVELOPMENT.md) for builds, tests and packaging. To send a bundle from another application, try the [Local Bridge example](docs/examples/generic-adapter/).

## Get involved

- [Report a bug](https://github.com/Hisakazu333/NekoLattice/issues/new/choose) with the OS, app version, steps and observed behavior. Please [report security issues privately](SECURITY.md).
- For code or documentation changes, branch from `develop` and open a PR against `develop`. See [Contributing](CONTRIBUTING.md).

[Documentation](docs/README.md) · [Feature status](docs/product/STATUS.md) · [Apache-2.0](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md)
