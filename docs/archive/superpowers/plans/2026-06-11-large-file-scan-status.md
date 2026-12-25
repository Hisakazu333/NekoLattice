# Reporting the cost of building a transfer plan

11 June 2026 · Implementation note · [Original plan](https://github.com/Hisakazu333/NekoLattice/blob/664597e625d4a02571f3da28bce8c0bad22d0d81/docs/archive/superpowers/plans/2026-06-11-large-file-scan-status.md)

The smallest useful test tree had two files. `nested/one.txt` held `one` and `two.txt` held `two`. A scan should return two files and six bytes with the same manifest as a scan without notifications.

## Callback sequence

`create_source_plan_from_paths_with_progress(paths, on_progress)` reported the start of a scan, directory traversal, the path about to be hashed and completion. `create_source_plan_from_paths` remained available for callers such as the sidecar that did not need updates.

The service passed the callback through its planning API. Both desktop commands, `create_transfer_plan` and `create_transfer_plan_from_text`, emitted `transfer_scan_progress`. The event carried `phase`, `current_path`, `files_found`, `directories_found` and `bytes_found`.

## What the test protects

The first event is `started` and the last is `completed`. The final totals agree with the plan. The UI can display a path during hashing without treating the counted bytes as bytes sent. Resolving or rejecting the command clears the preparation state.

The original regression test, `emits_scan_progress_while_building_source_plan`, lives in [manifest_builder.rs](../../../../crates/nekolattice-storage/src/manifest_builder.rs). The desktop [send commands](../../../../apps/desktop/src-tauri/src/commands/send.rs) and [event listener](../../../../apps/desktop/src/context/AppContext.tsx) show the other ends of the callback.

[Why the design avoided a percentage](../specs/2026-06-11-large-file-scan-status-design.md)
