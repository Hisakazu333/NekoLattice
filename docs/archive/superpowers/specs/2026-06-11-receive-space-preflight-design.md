# How much space does a resumed transfer need?

11 June 2026 · Design note · [Original design](https://github.com/Hisakazu333/NekoLattice/blob/664597e625d4a02571f3da28bce8c0bad22d0d81/docs/archive/superpowers/specs/2026-06-11-receive-space-preflight-design.md)

A 5 GiB offer can arrive when the receiver already has most of the files. Comparing the full offer size with free space would reject a transfer that could fit. Waiting for a write to fail could waste several GiB of network traffic.

The proposal used the receiver’s existing resume plan. Subtract completed files and usable partial prefixes from the expected total, with a lower bound of zero. Check the volume containing the receive directory. The source volume and the system’s default volume may be different.

## Decision point

1. Read `file.offer` and apply the receiver’s policy.
2. Build the resume plan and calculate the remaining bytes.
3. Ask the local filesystem for available space. The design used `statvfs` on Unix and `GetDiskFreeSpaceExW` on Windows.
4. If the check passes, send `file.accept` with offsets. Otherwise decline before reading any payload. A failed space probe is also an error.

The sender can display the decline while the receiver shows the local reason. No additional wire message or second approval dialog is needed. This check reserves no space. Another process may still fill the volume after acceptance.

[Worked example and regression tests](../plans/2026-06-11-receive-space-preflight.md) · [Storage implementation](../../../../crates/nekolattice-storage/src/space.rs)
