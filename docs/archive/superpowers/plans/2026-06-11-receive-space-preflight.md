# Checking free space before accepting files

11 June 2026 · Implementation note · [Original plan](https://github.com/Hisakazu333/NekoLattice/blob/664597e625d4a02571f3da28bce8c0bad22d0d81/docs/archive/superpowers/plans/2026-06-11-receive-space-preflight.md)

The regression fixture offered 120 bytes. The receiver already had the first file in full and 15 bytes of the second.

| File | Offered | Reusable | Remaining |
| --- | ---: | ---: | ---: |
| `drop/done.bin` | 40 | 40 | 0 |
| `drop/partial.bin` | 60 | 15 | 45 |
| New data | 20 | 0 | 20 |
| Total | 120 | 55 | 65 |

The [storage test](../../../../crates/nekolattice-storage/src/space.rs) checks that `remaining_receive_bytes` returns 65. In the second case 25 of 100 bytes are already on disk. The 75 remaining bytes do not fit in the 70 available. The helper accepts an explicit free-space value so the test does not have to fill a disk.

The [offer handler](../../../../crates/nekolattice-service/src/offer_acceptance.rs) checks after calculating the resume plan and before sending `file.accept`. On failure, the stable decline reason is `insufficient receive space`. The desktop [error mapper](../../../../apps/desktop/src-tauri/src/commands/transfer_feedback.rs) explains which side needs space.

The [service test](../../../../crates/nekolattice-service/src/tests/transfer.rs) checks the decline from both peers. The later P1-011 and P1-012 cases exercise real volumes in opposite directions.

[Design rationale](../specs/2026-06-11-receive-space-preflight-design.md) · [Cross-platform cases](../../../testing/LARGE_FILE_TRANSFER_MATRIX.md)
