# What to show before the first byte leaves the computer

11 June 2026 · Design note · [Original design](https://github.com/Hisakazu333/NekoLattice/blob/664597e625d4a02571f3da28bce8c0bad22d0d81/docs/archive/superpowers/specs/2026-06-11-large-file-scan-status-design.md)

A sender selects a folder and waits. The app is walking the tree and hashing each file, but the recipient has no offer to accept yet. A transfer bar at 0% makes that wait look like a stalled connection.

The design called this step *preparation*. The window could show the path being read, how many files and folders had been found, and how many bytes those files contained. There was no denominator for a percentage until traversal finished.

| Phase | What the sender knows |
| --- | --- |
| `started` | A new selection replaced the previous plan. |
| `scanning` | The walker found another entry. Totals can still grow. |
| `hashing` | The current file has been identified and its contents are being read. |
| `completed` | The plan is ready. No transfer speed can be inferred yet. |

The manifest builder would report changes to the transfer service. The desktop host could then forward them as `transfer_scan_progress`. The display would clear on success, failure or a new selection. Filesystem errors would still be returned by the command.

This kept path traversal and SHA-256 in Rust. It also left the TCP frames, transfer progress, speed, ETA and history unchanged. A slow disk could now be distinguished from a slow network.

[Implementation and test fixture](../plans/2026-06-11-large-file-scan-status.md) · [Transfer test matrix](../../../testing/LARGE_FILE_TRANSFER_MATRIX.md)
