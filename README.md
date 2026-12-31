# NekoLattice

<p align="center">
  <img src="apps/desktop/src-tauri/icons/icon.png" alt="NekoLattice" width="128" height="128" />
</p>

**Languages:** [English](README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [Русский](README.ru.md) · [Español](README.es.md) · [Português (Brasil)](README.pt-BR.md)

[![Website](https://img.shields.io/badge/website-cuyitech.com-4b62b6)](https://www.cuyitech.com/nekolattice/)
[![CI](https://github.com/Hisakazu333/NekoLattice/actions/workflows/ci.yml/badge.svg)](https://github.com/Hisakazu333/NekoLattice/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/Hisakazu333/NekoLattice)](https://github.com/Hisakazu333/NekoLattice/releases)
[![Platform](https://img.shields.io/badge/platform-macOS%20%7C%20Windows-lightgrey)](#download-and-installation)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)

**Open-source cross-device communication and personal distributed computing infrastructure, for people and AI agents.**

Transfer files, folders, text and structured bundles directly between macOS and Windows, or grant paired devices scoped access to a remote workspace and isolated terminal. Peers are discovered on the LAN automatically; cross-network transfers use optional iroh / QUIC direct connections or public relays, without a cloud drive.

NekoLattice is the standalone desktop implementation of **NekoLattice Core / Protocol**, the shared foundation for **NekoPapa** (desktop AI agent) and **NekoBuddy** (mobile). Upper-layer products share device identity, encrypted sessions, transport and operation contracts instead of building separate stacks.

> Formerly NekoDrop / NekoLink. Existing wire formats, device identities and local settings remain compatible. See [brand migration](docs/dev/BRAND_MIGRATION.en.md).

> [!CAUTION]
> **Security notice (2026-12-08).** `neko-drop[.]com` and all other third-party download sites are not official distribution channels ([Issue #270](https://github.com/Hisakazu333/NekoLattice/issues/270) · [Security advisory](https://www.cuyitech.com/security/#adv-20261208)). Do not download or run installers from unofficial sites, bypass SmartScreen or grant admin privileges to them. Download only from the official website ([www.cuyitech.com/nekolattice/#download](https://www.cuyitech.com/nekolattice/#download)) or [GitHub Releases](https://github.com/Hisakazu333/NekoLattice/releases), and verify against the published SHA-256 checksums / `SHA256SUMS.txt`. If you have already run a suspicious installer, stop using it, disconnect from the network and investigate the device.

---

![Work Mac showing the drop target and shared folder for Studio PC](docs/assets/desktop/en.png)

*Example devices shown. `Design` is a folder Studio PC granted to Work Mac; ordinary file transfers do not require sharing a folder.*

## What it does

See [STATUS.md](docs/product/STATUS.en.md) for full scope and known limits.

| Area | Status | Details |
| --- | --- | --- |
| **Files, folders & text** | Available | Drag-and-drop, `⌘N`/`Ctrl+N` note + attachments, cross-page Receive panel, SHA-256 verification, offset resume, persistent queue and rate limits |
| **LAN & cross-network** | Available | mDNS discovery, receive codes and `IP:port`; cross-network receiving is off by default and supports iroh / QUIC direct or optional n0 public relays |
| **Identity & encryption** | Available | Persistent Ed25519 identity, short-code pairing, X25519 + HKDF-SHA256 authenticated sessions and per-block encrypted file frames (legacy plaintext is manual-approval only) |
| **Remote workspace** | Experimental (LAN) | Host picks a folder and grants access per device; read-only by default and ends on quit; browse, edit, resumable copy and audit logs; isolated terminal requires separate approval and local Docker ([guide](docs/dev/REMOTE_WORKSPACE.en.md)) |
| **Bundles & Local Bridge** | Partial | Structured packages (`session`, `skill`, `workspace`, `agent_profile`, `config_snapshot`) with staging, conflict policies and verified rollback; loopback-only `POST /bridge/request` with user-confirmed scoped permissions ([Bundle spec](docs/dev/BUNDLE_SPEC.en.md) · [Adapter spec](docs/dev/ADAPTER_SPEC.en.md)) |
| **Headless CLI** | Available | `plan`, `send`, `receive`, `receive-iroh` and `text` via `nekolattice-sidecar` |
| **NekoPapa / NekoBuddy / MCP** | Planned | Cross-device agent task delegation, mobile handoff, local open-source MCP server and personal computing fabric ([Vision](docs/product/VISION.en.md) · [Roadmap](docs/product/ROADMAP.en.md)) |

## Architecture

NekoLattice Core defines application-neutral communication and security contracts without tying into any model, agent framework or private database.

```mermaid
flowchart TD
    ND["NekoLattice · Transfer / remote workspace"]
    NP["NekoPapa · Desktop agent (planned)"]
    NB["NekoBuddy · Mobile (planned)"]
    APP["Other local apps / scripts"]
    UI["Tauri 2 / React 19"]
    BR["Local Bridge / Adapter (partial)"]
    SDK["Mobile & agent integration (planned)"]
    ND --> UI
    NP -.-> BR
    NB -.-> SDK
    APP --> BR
    subgraph NL["NekoLattice Core"]
        ID["Identity / trusted pairing"]
        SES["Authenticated encrypted sessions / envelopes / capabilities"]
        DATA["Files / text / bundles"]
        OPS["Remote workspace (experimental) / tasks (planned)"]
        TRANS["Transport abstraction"]
        ID --> SES
        SES --> DATA
        SES --> OPS
        DATA --> TRANS
        OPS --> TRANS
    end
    UI --> ID
    BR --> ID
    SDK -.-> ID
    TRANS --> TCP["mDNS + TCP · LAN"]
    TRANS --> IROH["iroh / QUIC · cross-network"]
    IROH --> DIRECT["Direct NAT traversal"]
    IROH --> RELAY["Optional n0 public relay"]
```

*Solid lines are implemented; dashed lines are planned. Remote workspace currently uses LAN TCP only.*

* **Desktop**: Tauri 2, React 19, TypeScript, Vite (`apps/desktop`)
* **Rust crates**: `nekolattice-core` (domain types), `nekolattice-protocol` (wire & session crypto), `nekolattice-network` (mDNS / TCP / iroh), `nekolattice-service` (orchestration & workspace policy), `nekolattice-storage` (writes, resume, history & bundles), `nekolattice-sidecar` (CLI). See [Architecture](docs/dev/ARCHITECTURE.md) and [Code map](docs/dev/MODULES.md).

## Download and installation

* **Official channels**: [Cuyi Technology official website](https://www.cuyitech.com/nekolattice/#download) is NekoLattice's official distribution page (operated by Beijing Cuyi Technology Co., Ltd., linking directly to official release installers and SHA-256 checksums); this GitHub repository hosts the open-source code, community development and [GitHub Releases](https://github.com/Hisakazu333/NekoLattice/releases).
* **Platforms**: macOS (Apple Silicon / Intel DMG), Windows 10 / 11 x64 (NSIS installer); Linux headless CLI builds from source. Not a native AirDrop, Quick Share or LocalSend implementation—both sides need a compatible client.
* **Latest release**: [Official download page (v0.2.0)](https://www.cuyitech.com/nekolattice/#download) · [GitHub Releases (v0.2.0)](https://github.com/Hisakazu333/NekoLattice/releases/tag/v0.2.0) · [Transfer guide](docs/guides/transfer.en.md). Upgrading from NekoDrop v0.1.1? Read the [v0.2.0 upgrade notes](docs/release-notes/v0.2.0.md#upgrading-from-nekodrop) (v0.1.1 does not check for updates automatically).
* **Verify your download**: Installers are currently unsigned. Compare against the official download page and [`SHA256SUMS.txt`](https://github.com/Hisakazu333/NekoLattice/releases/download/v0.2.0/SHA256SUMS.txt) before installing (`shasum -a 256 <file>` on macOS; `Get-FileHash <file> -Algorithm SHA256` in Windows PowerShell).

**Privacy & network limits**: Cross-network receiving is off by default. Public n0 relays forward ciphertext only, but can see IP addresses and connection times; a v0.1.1 sender may still contact n0 even when the receiver selects direct mode. OS Keychain / Credential Manager key storage, key rotation and signed releases are still planned ([security model](docs/dev/SECURITY.md)).

## Development and documentation

```bash
npm ci
npm run build
cargo test --workspace
npm run tauri dev
```

Headless CLI: `cargo run -p nekolattice-sidecar -- --help` (`receive-iroh` skips pairing confirmation; use only in controlled environments). Packaging: `./scripts/package-desktop.sh --dmg` (macOS), `npm run package:windows -- -Bundles nsis` (Windows).

* **Guides & releases**: [Transfer guide](docs/guides/transfer.en.md) · [Bundles](docs/guides/bundles.en.md) · [Remote workspace](docs/dev/REMOTE_WORKSPACE.en.md) · [Changelog](CHANGELOG.md) · [Brand migration](docs/dev/BRAND_MIGRATION.en.md)
* **Product & plans**: [Status](docs/product/STATUS.en.md) · [Product](docs/product/PRODUCT.en.md) · [Roadmap](docs/product/ROADMAP.en.md) · [Vision](docs/product/VISION.en.md)
* **Engineering**: [Development](docs/dev/DEVELOPMENT.en.md) · [Architecture](docs/dev/ARCHITECTURE.md) · [Code map](docs/dev/MODULES.md) · [Protocol](docs/dev/PROTOCOL.md) · [Security](docs/dev/SECURITY.md) · [Test matrix](docs/testing/LARGE_FILE_TRANSFER_MATRIX.md) · [Full index](docs/README.en.md)

## Contributing and license

Issues, forks and pull requests are welcome. Discuss substantial designs in an issue first; fork, branch from upstream `develop` and target `develop` ([CONTRIBUTING.md](CONTRIBUTING.md) · [AGENTS.md](AGENTS.md)). Redact codes, keys and personal paths from public logs; report undisclosed vulnerabilities privately via [SECURITY.md](SECURITY.md).

Participation is voluntary and unpaid. **Only the repository owner ([@Hisakazu333](https://github.com/Hisakazu333)) may merge upstream PRs, manage permissions or publish releases** ([GOVERNANCE.md](GOVERNANCE.md)).

Licensed under [Apache License 2.0](LICENSE); see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for third-party components. Official distribution and maintenance support are provided by Beijing Cuyi Technology Co., Ltd. ([www.cuyitech.com/nekolattice/](https://www.cuyitech.com/nekolattice/)), with full attribution preserved for community contributors. NekoLattice has no affiliation with unauthorized download sites. NekoPapa and NekoBuddy have separate licensing and release policies.

[![Star History Chart](https://api.star-history.com/svg?repos=Hisakazu333/NekoLattice&type=Date)](https://star-history.com/#Hisakazu333/NekoLattice&Date)
