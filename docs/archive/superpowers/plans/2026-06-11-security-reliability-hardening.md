# Checks proposed before the first installer builds

11 June 2026 · Implementation note · [Original plan](https://github.com/Hisakazu333/NekoLattice/blob/664597e625d4a02571f3da28bce8c0bad22d0d81/docs/archive/superpowers/plans/2026-06-11-security-reliability-hardening.md)

The June review focused on five decisions that affected a user before a file was written.

| Decision | Proposed check |
| --- | --- |
| Allocate space for incoming file headers | Bound the count in `read_file_count` and compare it with the accepted offer before allocation. |
| Advertise device capabilities | Omit `EncryptedSession` and `DesktopAgentHost` until the desktop actually implements the advertised feature. |
| Accept a pasted path | Normalize quotes and reject empty input, replacement characters and Windows-unsafe path segments before checking for the file. |
| Interpret an old auto-accept preference | Preserve the stored value, but ask the user until paired sessions can authenticate the sender. |
| Load the webview | Restrict remote scripts while allowing the resources and styles needed by the packaged application. |

The fourth item was a temporary compatibility rule. The desktop now checks the signed identity, saved key and receive policy. See [who can send automatically](../../../dev/SECURITY.md#receiving-files).

The relevant checks are split between [network frame tests](../../../../crates/nekolattice-network/src/tcp_file/tests/file_frames.rs), [receive policy tests](../../../../apps/desktop/src-tauri/src/commands/tests/receive_policy.rs) and the [Tauri configuration](../../../../apps/desktop/src-tauri/tauri.conf.json).

[October review of the desktop client](../../../dev/audit-2026-10-03.md)
