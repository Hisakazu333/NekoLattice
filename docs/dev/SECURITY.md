# Desktop security model

Pairing records a public key. The receiver still decides whether to accept files. Sharing a folder, opening a terminal and letting a local application act on the user’s behalf each require a separate decision.

For a private report, follow the [security policy](../../SECURITY.md). This page describes the current `v0.2.x` architecture; check the [release notes](../release-notes/v0.2.1.md) before relying on a fix in a downloaded build.

## Receiving files

The [default policy](../../crates/nekolattice-core/src/config.rs) is `always_ask`. The desktop checks the [current policy and trust record](../../apps/desktop/src-tauri/src/commands/receive_decision.rs) before exposing a pending offer.

| Policy | Authenticated, paired sender | Other eligible senders |
| --- | --- | --- |
| `always_ask` | Ask | Ask |
| `auto_accept_trusted` | Accept if the offer matches the stored device ID and fingerprint | Ask |
| `block_all` | Reject | Reject |

An offer that claims a paired device ID without the matching authenticated session is rejected. A paired device whose key has changed needs attention before another trusted transfer. If the change was expected, compare the new identity locally and pair again.

Check the sender, files, size and destination before accepting. A valid checksum only says the contents matched the sender’s manifest. A compromised sender can still send a harmful file. See [policy tests](../../apps/desktop/src-tauri/src/commands/tests/receive_policy.rs).

## Identity and pairing

The desktop writes [`device_identity.json`](../../apps/desktop/src-tauri/src/device_identity.rs) under the OS application data directory. Schema v2 includes the Ed25519 signing seed. The loader migrates schema v1 locally. Treat this file like a private key. The app does not yet keep the signing key in Keychain or Windows Credential Manager.

1. Discovery or a connection code supplies an endpoint and may supply public identity information. Names, addresses and discovery announcements are insufficient to establish trust.
2. During pairing, compare the short code on the two devices. Decline if either screen differs or the other device is unexpected.
3. [`trusted_devices.json`](../../apps/desktop/src-tauri/src/trusted_devices.rs) stores the ID, public key, fingerprint, display name, alias, platform, last endpoint, pairing code and timestamps. Records with inconsistent key material are rejected. Older records without a public key require a new pairing.
4. Subsequent signed sessions must match the saved key. A direct address or one-time ticket can establish an authenticated session with a new peer without adding a trust record.

Do not share a copy of the app data directory in a bug report. History, pending paths, authorization records and access logs can identify users, devices and files.

## What travels over the network

| History value | What it tells you |
| --- | --- |
| `authenticated_encrypted_session` | Both sides verified signed session identities. Check the pairing record separately. |
| `encrypted_session` | Session payloads were encrypted. Do not infer a paired identity. |
| `legacy_plain` | The compatibility path used plaintext. Manual approval is required. |
| Missing value | Older history has no recorded mode. Leave the indicator blank. |

[The handshake](PROTOCOL.md#authenticated-sessions) exchanges ephemeral X25519 keys and derives directional keys with HKDF-SHA256. Authenticated peers verify Ed25519 bindings to the transcript. Encrypted control frames carry offers and decisions, with a replay window on read. Encrypted file blocks bind their path, offset, size, transfer ID and traffic header to the payload. The receiver opens one block at a time.

File contents and metadata have different exposure. Discovery advertises the device to the LAN. The application-level file header contains the relative path, size and digest. On TCP that header is visible even when file contents are encrypted. Avoid putting private information in file or device names.

Cross-network receiving is off by default. With relay mode enabled, public n0 relays forward ciphertext and can observe metadata such as IP addresses and connection times. [This branch](../../crates/nekolattice-network/src/iroh_transport.rs) disables relays on direct endpoints. Earlier senders may still contact n0. Neither mode provides traffic anonymity.

## Files on disk

[Manifest checks](../../crates/nekolattice-protocol/src/transfer.rs) reject absolute paths, parent traversal, invalid separators, empty segments and Windows-unsafe names. The receiver checks available space, tracks partial data and verifies the final size and SHA-256. The [storage writer](../../crates/nekolattice-storage/src/received_file.rs) publishes the verified file without replacing a different file that appeared at the destination. A matching completed file may be reused during resume.

A directory received over plaintext stays an ordinary directory. For [bundle staging](../../crates/nekolattice-service/src/bundle_staging.rs), `skill`, `session`, `workspace` and `agent_profile` require an authenticated encrypted session. A `config_snapshot` can be staged over an encrypted session without a signed identity. Treat its contents as untrusted.

Staging grants no right to run or install the contents. Import writes to the local import area. The default conflict policy is `reject`. `rename` chooses another destination and `skip_conflicts` leaves existing files in place. Rollback verifies each recorded file’s path, type and SHA-256 against the import receipt before removing anything; modified, missing, symlinked or unverified files stop rollback and stay on disk. Older v1 receipts without recorded hashes cannot roll back automatically. See the [bundle specification](BUNDLE_SPEC.md).

## Remote workspace

A fresh installation or migration from the old host starts with sharing off. The current settings use `remote_access_v2_enabled` and `isolated_terminal_requests`. A previous folder path is only a hint for the local picker. Disable sharing before downgrading to an older host.

### Grant checks

The owner enables LAN requests on TCP 45822, selects a root locally and grants one paired device access to that root or a subfolder. Do not forward the port to the internet. An older peer may probe workspace status but cannot issue file or terminal operations under the old authorization rules. The controller rejects broad legacy access.

The [host](../../crates/nekolattice-service/src/workspace.rs) checks the authenticated identity, current pairing and pairing time, grant ID, directory identity, expiry and requested operation. The default grant is read-only until the sharing application exits. Changing the grant, replacing or removing the root, unpairing or disabling sharing invalidates old access. Revocation cannot recall files the other device already saved.

### Journal and recovery

The [local journal](../../crates/nekolattice-storage/src/workspace/journal.rs) stores grants and up to 500 access records in `workspace-access.json`. Entries can include names, fingerprints, relative paths, operations, results and times. A rename records both paths. Consecutive reads can be coalesced and a published upload is logged by final name. Denials and conflicts remain visible. File contents, request reasons and terminal traffic are excluded. The log is editable by a local administrator. Clearing it does not revoke grants.

A failed journal write stops the operation. When a same-directory rename is still possible, the host quarantines the snapshot as `workspace-access.revoked.json` and recovers only the log on restart. A corrupt or newer journal is not silently overwritten. If even the rename fails, or settings cannot be saved, the old grants or switches may still be on disk. Stop sharing, preserve the affected files, repair storage or permissions and check grants before restarting or enabling access.

### Writes and interruptions

Text edits are limited to 256 KiB. Saving checks the expected SHA-256, writes a temporary file in the same directory and replaces the selected version. The editor offers a comparison, the remote version, an explicit overwrite or a separate copy on conflict. macOS and Linux can check again after an exchange. Windows checks before replacement. Other local writers can still race the save. Do not assume a transactional compare-and-swap on every filesystem.

Workspace copies use the current grant for every chunk. The controller keeps open file handles and hash state in memory. If the connection drops, the controller can query the checkpoint for its own upload under the same grant. Before continuing, it checks the staged offset and prefix hash. If only the final acknowledgment was lost, it checks the published path and hash instead. Older hosts without `copy_resume` require a manual check before another upload.

The [job manager](../../crates/nekolattice-service/src/workspace/copy/jobs.rs) permits eight live jobs. Retry delays grow from 1 to 16 seconds. A wait without progress lasts at most ten minutes, including pauses. Final publication cannot be cancelled. Access loss, cancellation and expiry trigger cleanup attempts. Idle uploads expire after about 15 minutes. A crash can leave staging data behind. Restarting the application loses in-memory recovery state.

### Terminal isolation

A file grant alone never enables a shell. Terminal requests start disabled and each new session requires local approval. The host checks its local Docker engine and a [pinned Alpine image](../../crates/nekolattice-service/src/workspace/sandbox.rs). It does not pull the image automatically or fall back to a host shell.

Each session gets a new container and a non-root `sh` PTY. The empty `/workspace` is private to the container. Neither the shared folder nor the Docker socket is mounted. The root filesystem is read-only, network mode is [`none`](https://docs.docker.com/engine/network/drivers/none/), Linux capabilities are dropped and privilege escalation is disabled. Limits are one CPU, 256 MiB of memory, 64 processes, 64 MiB for `/workspace` and 16 MiB for `/tmp`.

Only one terminal can run at a time. Either side may disconnect. The [session manager](../../crates/nekolattice-service/src/workspace/terminals.rs) closes it on grant loss, after 20 seconds without a poll, five minutes without input or 30 minutes total. A separate container process exits on input closure or a missed lease of about 12 seconds. Engine failures may delay cleanup. Isolation depends on the [Docker daemon](https://docs.docker.com/engine/security/), image and host kernel.

[Setup and revocation](REMOTE_WORKSPACE.md) · [Two-computer test procedure](../testing/REMOTE_WORKSPACE.md) · [Default permissions](https://github.com/Hisakazu333/NekoLattice/issues/296) · [Device grants and isolation](https://github.com/Hisakazu333/NekoLattice/issues/297)

## Local Bridge

The [HTTP listener](../../apps/desktop/src-tauri/src/local_bridge_runtime.rs) binds to `127.0.0.1`. It accepts `POST /bridge/request`, with a 16 KiB header limit, a 64 KiB body limit and five-second socket I/O timeouts. Do not publish the port through a proxy.

A process supplies its own `client_id` and `app_kind`. A matching name is not proof of the executable’s identity. Another local process could present the same values. Confirm only requests you initiated. Revoke unused grants under **AI & apps**.

Authorization checks cover both identity fields, scope and expiry. Only unexpired records are restored. A successful response updates the scopes actually used. Reading devices, status and bundle details uses separate scopes. Once a scope is granted, the background worker can execute queued sends, imports and rollbacks without a second prompt. A send also checks the trusted target. Action events and results are filtered by the caller’s identity and omit local import paths.

A local app needs the separate `workspace.changes.read` scope and must set `include_workspace_changes` on each poll. This reveals filenames and operations across the shared workspace, including subfolders granted to different peers. The permission belongs to the local app and remains valid if you switch shared folders. Revoke it before changing folders if necessary. Events contain relative paths and timestamps. They grant no access to file contents. Pending polls check the grant again on wake and expiry.

See the [API reference](ADAPTER_SPEC.md) and [authorization tests](../../apps/desktop/src-tauri/src/commands/tests/bridge_authorization_store.rs).

## Dependency audits

```sh
npm run security:audit
```

The [audit script](../../scripts/audit-supported-platforms.mjs) runs npm’s audit and queries OSV for crates in the dependency graphs of `aarch64-apple-darwin`, `x86_64-apple-darwin` and `x86_64-pc-windows-msvc`. The audit fetches the full OSV records and groups aliases. A failed primary lookup fails the audit. It looks for a published severity or a CVSS 3.x score, including on aliases.

Moderate or higher findings block CI. When the only score is a vector the checker cannot evaluate, such as CVSS 4.0, it also blocks CI as `UNSCORED`. Advisories with no published rating appear in `Unrated findings` for manual review.

Dependabot can flag a package anywhere in `Cargo.lock`. For example, [RUSTSEC-2024-0429](https://rustsec.org/advisories/RUSTSEC-2024-0429.html) affects the locked `glib` 0.18.5 in the Linux GTK/WebKit dependency chain. The advisory lists 0.20.0 as the first patched release. Check the affected target when updating Tauri, wry or webkit2gtk. Keep the lockfile consistent with the resolved dependencies.
