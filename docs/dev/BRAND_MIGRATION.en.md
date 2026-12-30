# Upgrading from NekoDrop

[简体中文](BRAND_MIGRATION.md) · [v0.2.0 upgrade notes](../release-notes/v0.2.0.md#upgrading-from-nekodrop) · [Project home](../../README.md)

NekoDrop was renamed to **NekoLattice**. NekoLink is now **NekoLattice Core**, and the wire protocol is **NekoLattice Protocol**. Published [v0.1.1 installers](https://github.com/Hisakazu333/NekoLattice/releases/tag/v0.1.1) keep their original filenames.

## What to check after installing

- **Receive folder.** The default folder moved to `~/NekoLattice`. If your existing config still pointed to a legacy default (`~/Downloads/NekoDrop` or `~/Downloads/NekoLattice`), new versions switch to `~/NekoLattice` for future transfers; custom folders stay unchanged. Existing files are never moved, and in-progress partials in the old folder are not resumed there.
- **Device identity.** The config directory is still named `NekoDrop`. Verify your paired devices and fingerprints before deciding whether to re-pair; do not delete the config folder just because of the rename.
- **Remote workspace.** Legacy sharing and terminal switches do not carry over automatically. Your previously selected folder may remain as a picker hint; after re-enabling requests, verify the folder and grant access per device. See [Share a folder](REMOTE_WORKSPACE.en.md).
- **OS permissions.** Because the app name and executable changed, recheck local network, file access and login-item permissions. Do not run the old and new apps side by side.
- **Transfer names.** Quick text messages save as `NekoLattice 文本 063616.txt` (with `-1` on same-second collisions), and multi-file transfers use the manifest name `NekoLattice Transfer`. Original filenames stay unchanged; older files and history entries may still show `NekoDrop` and do not need renaming.

## Legacy identifiers kept in code

These strings are stored on disk or exchanged on the wire with older peers. Keep them unchanged when updating user-facing copy.

| Purpose | Preserved values |
| --- | --- |
| Tauri identifier & app data dir | `app.nekodrop.desktop`, `NekoDrop` |
| Frontend local storage keys | `nekodrop.locale`, `nekodrop.sendQueue`, and other `nekodrop.*` keys |
| mDNS, receive codes, iroh ALPN, partial suffix | `_nekodrop._tcp.local.`, `nekodrop-v1;transport=…`, `nekodrop/1`, `.nekodrop-part` |
| Wire protocol & session context | `nekolink`, `nekolink/session-1/…`, original signing & frame contexts |
| Bundles & Adapter schemas | `nekolink.bundle.v1`, `nekolink.adapter.v1`, `nekolink.adapter.app_manifest.v1`, `min_nekolink_version` |
| Local Bridge | Existing request paths, event names and client IDs such as `nekodrop.settings` |

## Rust crate names

Internal directories, Cargo package names, path dependencies and Rust module paths were renamed on 2026-12-19. The desktop binary name is `NekoLattice`. Some Rust types such as `NekoDropError` and `NekoLinkTransport` keep their existing names.

| Old package | New package | Directory | Rust path |
| --- | --- | --- | --- |
| `nekodrop-core` | `nekolattice-core` | `crates/nekolattice-core` | `nekolattice_core::` |
| `nekodrop-network` | `nekolattice-network` | `crates/nekolattice-network` | `nekolattice_network::` |
| `nekodrop-service` | `nekolattice-service` | `crates/nekolattice-service` | `nekolattice_service::` |
| `nekodrop-storage` | `nekolattice-storage` | `crates/nekolattice-storage` | `nekolattice_storage::` |
| `nekolink-protocol` | `nekolattice-protocol` | `crates/nekolattice-protocol` | `nekolattice_protocol::` |
| `nekodrop-desktop` | `nekolattice-desktop` | `apps/desktop/src-tauri` (unchanged) | — |
| `nekodrop-sidecar` (incl. bin) | `nekolattice-sidecar` | `apps/sidecar` (unchanged) | — |

Use the new package names with Cargo (for example `cargo test -p nekolattice-desktop`). Historical audit notes and archives keep their original paths.

## Pre-release checklist

1. Verify both fresh installs and upgrades from older versions on macOS and Windows: identities, settings, history, grants, cross-version transfers and installer SHA-256 hashes.
2. Verify redirects from the old repository URL, local remotes, badges, third-party links and update-check URLs. The canonical repository is [Hisakazu333/NekoLattice](https://github.com/Hisakazu333/NekoLattice).
3. Historical releases keep their original assets. Renaming the repository does not imply ownership of domains, trademarks, or names on npm, PyPI or crates.io.
