# NekoLattice Roadmap

[简体中文](ROADMAP.md) · [Current status](STATUS.en.md) · [Vision](VISION.en.md)

This roadmap covers upcoming priorities and architectural boundaries. For what is already shipped and verified, see [STATUS.en.md](STATUS.en.md).

**Remote workspace.** [#296](https://github.com/Hisakazu333/NekoLattice/issues/296) and [#297](https://github.com/Hisakazu333/NekoLattice/issues/297) established default-off sharing, per-device folder grants and container-isolated terminals, covered by loopback and disconnect tests. Next up: two-physical-machine verification across macOS and Windows covering legacy upgrades, discovery, native pickers, revocation and missing-Docker behavior ([test steps](../testing/REMOTE_WORKSPACE.en.md)).

## Unified roadmap

NekoLattice Core is the shared application-layer communication foundation for NekoLattice (desktop), NekoPapa (desktop AI agent) and NekoBuddy (mobile). Upper-layer products reuse the same identity, pairing, transport, bundle and operation contracts rather than building separate transfer stacks.

| Phase | Current foundation | Next deliverables |
| --- | --- | --- |
| **1. Trusted communication** | TCP / iroh, Ed25519 identity, authenticated encrypted sessions, resumable transfers | Narrow legacy plaintext compatibility, OS Keychain / Credential Manager storage, key rotation, broader real-network verification |
| **2. Data exchange** | Bundles v1, staging, import receipts, verified rollback, Local Bridge | Real application adapters, version/conflict contracts, richer event streaming beyond short-wait polling |
| **3. Agent operation layer** | Experimental LAN remote workspace, per-device grants, Docker-isolated terminal | Typed remote operations, explicit approval/isolation/audit, timeouts and cancellation (never treating pairing as unrestricted shell access) |
| **4. NekoPapa desktop** | Shared desktop communication foundation | First end-to-end cross-device agent task: request, authorize, execute, report results and recover from failure |
| **5. NekoBuddy mobile** | Shared protocol and bundle specs | Mobile discovery, pairing, transfer and task handoff within OS sandboxes and permissions |
| **6. Collaborative fabric** | Transport abstraction and action tracking | Capability discovery, task scheduling, SDK / local open-source MCP server, self-hosted relay and mobile network support |

**Release security (in parallel)**: GitHub Artifact Attestations, Windows Authenticode signing, macOS Developer ID signing and notarization, signed updates and an official download portal—none delivered yet (see [#270](https://github.com/Hisakazu333/NekoLattice/issues/270)).

## Completed foundations

- **Authenticated encrypted sessions**: X25519 + HKDF-SHA256 key agreement, Ed25519 signed `session.identity` binding pinned to trusted public keys, replay-windowed encrypted `session.control`, streaming per-block encrypted file frames with AAD binding (`transfer_id`, `manifest_path`, `offset`, `plain_size`), and offset resume.
- **Cross-network transport (`iroh` 1.3.0)**: bridged behind `nekolattice-network`’s transport abstraction alongside default LAN TCP, supporting `off` / `direct` (QUIC NAT traversal, relays disabled) / `relay` (optional n0 public relay forwarding ciphertext only with metadata disclosure). Remaining: binding `device_id` to iroh node IDs, self-hosted relays, and broader NAT testing.
- **Bundles & Local Bridge**: v1 manifests, validation, staging, manual creation, conflict strategies (`reject` / `rename` / `skip_conflicts`), verified rollback, loopback HTTP bridge with user-confirmed scoped grants, idempotency, workspace change notifications and a runnable generic adapter sample.

## Explicit non-goals

- Cloud-drive file hosting or user account systems
- Public relays enabled by default
- Automatic syncing of all user configuration, tokens or private keys
- Unapproved remote execution or plaintext transfer of sensitive bundles
- Auto-importing received `session`, `skill` or `agent_profile` bundles without explicit user action
