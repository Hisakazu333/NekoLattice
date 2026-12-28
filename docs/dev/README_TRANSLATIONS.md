# Maintaining the READMEs

[English](../../README.md) is the repository landing page. Edit the translations alongside it when a change affects installation, the first transfer, a security warning or a supported platform.

| Locale | File |
| --- | --- |
| en | [README.md](../../README.md) |
| de | [README.de.md](../../README.de.md) |
| es | [README.es.md](../../README.es.md) |
| fr | [README.fr.md](../../README.fr.md) |
| ja | [README.ja.md](../../README.ja.md) |
| ko | [README.ko.md](../../README.ko.md) |
| pt-BR | [README.pt-BR.md](../../README.pt-BR.md) |
| ru | [README.ru.md](../../README.ru.md) |
| zh-CN | [README.zh-CN.md](../../README.zh-CN.md) |
| zh-TW | [README.zh-TW.md](../../README.zh-TW.md) |

Use the names people see on their screen. For example, v0.1.1 calls the string you paste into the sender a *connection code*. The development build calls it a *receive code*. Neither is the short code on the pairing prompt. Keep the Chinese button labels beside translations for v0.1.1. That release has a Simplified Chinese interface.

## When a version ships

1. Check the [published assets](https://github.com/Hisakazu333/NekoLattice/releases) before changing filenames, signing statements or download links. Preserve the NekoDrop names for v0.1.1.
2. Keep the GitHub `[!CAUTION]` notice and [#270](https://github.com/Hisakazu333/NekoLattice/issues/270) beside the download. Keep the reported domain defanged. Explain that a public n0 relay forwards ciphertext but sees metadata. A v0.1.1 sender can contact n0 even if the receiver chooses direct mode.
3. Mark screenshots from unreleased builds. Use sample devices and documentation addresses. Exclude real files, connection codes and device identities. Store the images under [assets/desktop](../assets/desktop/).
4. Preview the rendered page, follow the language links in both directions and try the installation steps. Check the [feature list](../product/STATUS.md) before describing a new feature as available.

The translations are open to native-speaker corrections. Keep commands, filenames and protocol identifiers unchanged. Product plans, including MCP, belong in the [roadmap](../product/ROADMAP.md).
