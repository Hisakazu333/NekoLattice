# NekoLattice Product Definition

[简体中文](PRODUCT.md) · [Current status](STATUS.en.md) · [Roadmap](ROADMAP.en.md)

The former NekoDrop desktop app is now **NekoLattice**; NekoLink is now **NekoLattice Core** and **NekoLattice Protocol**. Legacy wire and storage identifiers remain unchanged for compatibility.

## Product positioning

NekoLattice is an open-source cross-device communication, data transfer and remote-operation desktop app for people and AI agents. It is the standalone desktop implementation of **NekoLattice Core**, and the shared communication foundation for **NekoPapa** (desktop AI agent) and **NekoBuddy** (mobile AI learning and companionship).

| Component | Responsibility |
| --- | --- |
| **NekoLattice Core** | Application-neutral device identity, trusted pairing, authenticated sessions, transport, bundles and operation contracts |
| **NekoLattice** | Desktop file/text/bundle transfer, device management, remote workspace and Local Bridge integration |
| **NekoPapa** | Desktop AI agent: task understanding, planning, tool use and execution (planned to build on NekoLattice Core) |
| **NekoBuddy** | Mobile learning, companionship and personal device entry point (planned to build on NekoLattice Core) |

Upper-layer products share transport and operation contracts rather than private databases or implicit permissions. Cross-product integration is not yet delivered; see [STATUS.en.md](STATUS.en.md).

## Target users

- **Individuals, students and developers on macOS & Windows**: send files, folders, notes, assets and build artifacts directly without a cloud drive.
- **Multi-device users**: browse, edit and copy files across trusted LAN computers with explicit per-device folder grants and resumable transfers.
- **App & agent developers**: exchange verifiable bundles and observe transfer/workspace events through Local Bridge.
- **Future NekoPapa / NekoBuddy users**: hand off authorized context, delegate scoped tasks and observe real outcomes across devices.

## Product principles

- **Local first**: LAN use requires no cloud account; cross-network receiving is opt-in.
- **Explicit trust**: identity authentication and resource authorization are separate; remote workspace starts off, requires host-side folder selection and per-device grants (read-only by default), and isolated terminals require separate approval.
- **Application neutral**: protocols never bind to a specific model, agent framework or private database.
- **Recoverable**: transfers support retry and offset resume; bundle imports support plans, conflict strategies and verified rollback.
- **Observable**: progress, verification, access logs and failure reasons stay visible; unavailable capabilities fail explicitly.
- **User control**: sensitive bundles require authenticated sessions and explicit approval; credentials and private keys are never exported by default.

## Scope and boundaries

Standalone desktop transfer is the core shipping line. Remote workspace is experimental (LAN only), and Bundle / Local Bridge foundations are partially implemented. NekoPapa / NekoBuddy integration, general cross-device agent task protocols and NekoLattice MCP remain planned.

Out of scope: central cloud storage, user accounts, model inference or chat hosting inside this repository, silent remote execution, or automatic syncing of private configs and credentials.
