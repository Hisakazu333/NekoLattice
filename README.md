# NekoLattice

[English](README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [Русский](README.ru.md) · [Español](README.es.md) · [Português (Brasil)](README.pt-BR.md)

Send files, folders and text between Macs and Windows PCs. On a local network, the computers transfer files directly. You don't need an account or a cloud drive.

[Download](https://github.com/Hisakazu333/NekoLattice/releases) · [Transfer guide](docs/guides/transfer.en.md) · [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md)

## Install

Install the app on both computers. The project was called **NekoDrop** when [v0.1.1](https://github.com/Hisakazu333/NekoLattice/releases/tag/v0.1.1) shipped.

| Computer | Installer |
| --- | --- |
| Mac with Apple silicon | `NekoDrop_0.1.1_aarch64.dmg` |
| Mac with an Intel processor | `NekoDrop_0.1.1_x64.dmg` |
| Windows 10 or 11, x64 | `NekoDrop_0.1.1_x64-setup.exe` |

> [!CAUTION]
> Download only from this repository's [GitHub Releases](https://github.com/Hisakazu333/NekoLattice/releases). The v0.1.1 installers are unsigned. [Check the file](docs/guides/transfer.en.md#verify-the-installer) against `SHA256SUMS.txt` from the same release.
> Avoid `neko-drop[.]com`. [Issue #270](https://github.com/Hisakazu333/NekoLattice/issues/270) reports an impersonation site distributing an unverified installer. Don't run it or bypass OS warnings.

## Send a file

1. Open the app on both computers and turn on receiving. Check the destination folder on the receiving computer.
2. Select the other computer and request pairing. Compare the codes on both screens before accepting.
3. Drop a file on the other computer’s name. Check the filename and size on the receiving computer, then accept the transfer.

Can't see the other computer? Copy its **connection code** from Settings and paste it into the sender's app. The development build calls this a *receive code*. Sending by code doesn't pair the devices.

For computers on different networks, enable cross-network receiving on the destination and share its code privately. If you use a public n0 relay, it forwards encrypted data and can see connection metadata such as IP addresses and timing.

## In the development build

![Work Mac showing the drop target and shared folder for Studio PC](docs/assets/desktop/en.png)

This screenshot uses example devices. Studio PC has granted Work Mac access to the `Design` folder. You can send files without sharing a folder.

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
