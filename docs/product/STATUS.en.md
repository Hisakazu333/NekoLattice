# Current status

[简体中文](STATUS.md) · [Roadmap](ROADMAP.en.md) · [Project home](../../README.md)

As of 2026-12-31, this reflects the current `v0.2.1` / `develop` branch. Users still on [NekoDrop v0.1.1](../release-notes/v0.1.1.md) can check legacy UI differences in the [transfer guide](../guides/transfer.en.md).

| Area | Status | Notes & limits |
| --- | --- | --- |
| File, folder and text transfers | Available | macOS and Windows desktop; both ends must run compatible builds |
| LAN discovery, pairing and receive codes | Available | Discovery uses LAN multicast; sending by receive code does not pair automatically |
| Cross-network receiving | Available | Off by default; public n0 relays can see connection metadata |
| Queue, pause, rate limits and resume | Available | Ordinary send queues persist across restarts; resume depends on matching partial state |
| Remote workspace & isolated terminal | Experimental | LAN only, requires explicit per-device approval; not yet verified across two physical machines |
| Bundles & Local Bridge | Partial | Local authorization, staging, import and verified rollback; third-party apps supply their own adapters |
| Headless CLI | Available | Plan, send, receive and text transfers without desktop confirmation UI |
| Installers & update checks | Available | Notifies when a new release exists; manual download/install; installers are currently unsigned |

## Desktop app

- **This computer** shows weekly transfer counts (since local Monday 00:00 across retained history), trusted device count and recent received files, plus a quick toggle for remote access requests (confirming before revoking active grants).
- **New transfer** (`⌘N` / `Ctrl+N`) combines notes, files and folders; drafts persist across page switches but not across app restarts. Each [bundle](../guides/bundles.en.md) sends in its own batch.
- **Receive panel** opens from the toolbar to manage incoming offers, copy receive codes and adjust auto-copy, per-device folders and speed limits while switching pages (docked on wide windows, overlaid on narrow windows).
- **Pair a new device** supports LAN discovery and receive codes. First launch includes a skippable 6-step guide (replayable under **Settings → General**). Fingerprints show in four-character groups with full raw copy.
- **Devices** supports name/address filtering, weekly activity and manual retry against the last address (still verifying authenticated identity).
- **Sending**: pasting text or picking files adds to the draft (`⌘Return` / `Ctrl+Enter` submits); dropping files onto an online device sends immediately (blocked while a modal covers it).
- **In progress** separates **Waiting for you** from active **Transfers**; click a title for details, press `Esc` to collapse. Cancelling one receive does not turn off receiving, and incoming offers do not steal the active page.
- **Settings** configures device name, port, receive directory, approval policy, rate limits, sharing, retention and update checks, with light/dark themes and automatic `prefers-reduced-motion` support.
- **10 languages**: Simplified Chinese, Traditional Chinese, English, Japanese, Korean, German, French, Spanish, Brazilian Portuguese and Russian. OS-native errors may stay untranslated; RTL layouts are not supported yet.

## Connection & identity

[LAN discovery](../dev/modules/DISCOVERY_AND_TRANSPORT.en.md) uses mDNS / DNS-SD with receive-code and `IP:port` fallbacks (ports 1–65535). Pairing stores device ID, long-term Ed25519 public key, fingerprint and pairing timestamp; key mismatches halt trusted sends, and unpairing invalidates prior queues and confirmations.

[Desktop sessions](../dev/PROTOCOL.md) authenticate identity with signatures and encrypt control/file frames. History distinguishes authenticated encrypted, encrypted and legacy plaintext sessions. Unpaired peers always require manual approval; plaintext offers claiming a paired device ID are rejected.

Cross-network transfers use [iroh / QUIC](../../crates/nekolattice-network/src/iroh_transport.rs). Direct mode disables relays in v0.2.x (v0.1.1 senders may still contact n0); public relays forward ciphertext only while seeing IP addresses and connection times.

## Transfers, retention & cleanup

1. Sending scans files into a manifest with sizes and SHA-256 digests; oversized or mismatched manifests are rejected.
2. Receivers preview sender, file count, total size, sample paths and resumable bytes, checking free disk space before accepting.
3. `block_all` rejects external transfers; `auto_accept_trusted` applies only to authenticated sessions with matching pinned keys.
4. Ordinary sends retry transient connection errors once (never retrying refusals, cancellations, permission/path errors or checksum failures). Rate limits are in KB/s (`0` = unlimited).
5. Resumed files use valid `.nekodrop-part` prefixes and verify full SHA-256 before publishing; per-device folders update the recorded path.
6. History deduplicates by ID (up to 80 entries), filters/searches and supports 30/90-day retention. Default receive folder is `~/NekoLattice` (with a one-time custom folder icon on macOS; hidden Finder icon files are excluded from transfers and scans).
7. Directory scans skip symlinks and cap at 50,000 entries / 24 levels. Up to 256 local interrupted receives are tracked per folder; opt-in cleanup verifies identity, size, mtime and SHA-256 before deleting.

## Remote workspace

[Guide](../dev/REMOTE_WORKSPACE.en.md) · [Policy tests](../../crates/nekolattice-service/src/workspace/policy_tests.rs) · [Two-machine test steps](../testing/REMOTE_WORKSPACE.en.md)

- Starts disabled on fresh installs and upgrades (does not listen on TCP 45822 until enabled). Host picks one root and grants per device (read-only and session-scoped by default; subfolders supported).
- Supports browsing, creation, rename, version-checked text editing (up to 256 KiB with conflict review) and opt-in deletion.
- Resumable single-file upload/download runs under **In progress** across page switches with pause/resume/cancel and up to 10-minute disconnect retries (while app, grant and file stay valid).
- Host keeps up to 500 local access log entries. Isolated terminal sessions require per-session approval and local Docker with the pinned Alpine image (PTY resize + `Ctrl+C`, no host mounts, no network).
- Local editors can request [workspace change notifications](../dev/ADAPTER_SPEC.en.md#watch-remote-edits) for committed saves, uploads, new directories, renames and deletions.

## App integration

[Bundles](../dev/BUNDLE_SPEC.en.md) support manual creation, sending, verification, staging, preview, deletion, conflict-aware import and verified rollback within the local import area. Sensitive bundles require an authenticated encrypted session.

[Local Bridge](../dev/ADAPTER_SPEC.en.md) binds to loopback only (`127.0.0.1`) and supports authorization, device listing, transfer status, bundle detail/send/import/rollback, `events.poll` and `actions.results`. Caller identity is self-declared by local processes; see [security limits](../dev/SECURITY.md#local-bridge).

## Not yet provided

- No official Linux desktop installer, mobile transfer app, automated Windows firewall setup, self-hosted relay, cloud account or cloud storage.
- OS Keychain / Credential Manager storage for private keys, key rotation and signed/notarized installers are not delivered yet.
- Workspaces do not support multiple roots, cross-network access or cross-restart task recovery; Local Bridge uses polling without cross-restart event history.
- NekoLattice MCP, NekoPapa / NekoBuddy product integration, cross-device automation and compute/tool sharing remain design explorations in [VISION.en.md](VISION.en.md).
