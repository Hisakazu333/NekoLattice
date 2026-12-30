# Remote workspace tests

[简体中文](REMOTE_WORKSPACE.md) · [Usage guide](../dev/REMOTE_WORKSPACE.en.md) · [Default permissions #296](https://github.com/Hisakazu333/NekoLattice/issues/296) · [Device grants #297](https://github.com/Hisakazu333/NekoLattice/issues/297)

## Run locally

Run from the repository root. These suites do not require Docker:

```sh
cargo test --locked -p nekolattice-desktop -- remote_access workspace_copy bridge_workspace_changes path_dialog
cargo test --locked -p nekolattice-service --features remote-workspace workspace::policy_tests
cargo test --locked -p nekolattice-service --features remote-workspace workspace::copy
cargo test --locked -p nekolattice-storage --lib -- workspace::tests::download_ workspace::tests::upload_
node --test "apps/desktop/test/workspace*.test.*" "apps/desktop/test/remoteOverview.test.mjs"
```

The [upload loopback test](../../apps/desktop/src-tauri/src/commands/tests/workspace_copy.rs) transfers files over real TCP and polls Local Bridge notifications on the host. Across disconnect retries, staging chunks and temporary files must never emit notifications; recovery emits one final `upload` event, and the downloaded copy matches the source SHA-256.

To run the two ignored Docker sandbox tests, first pull the [pinned Alpine image](../dev/REMOTE_WORKSPACE.en.md#use-the-isolated-terminal) in a dedicated test environment:

```sh
cargo test --locked -p nekolattice-service --features remote-workspace workspace::sandbox -- --include-ignored --test-threads=1
```

## Two physical computers

Use disposable test profiles and temporary folders. Computer A shares a folder; computer B requests access. Record OS versions, app versions, network type, folders and file SHA-256 checksums, then swap roles and repeat.

| Scenario | Expected result |
| --- | --- |
| Start `npm run tauri dev` on both ends with both fresh configs and legacy configs that previously enabled sharing | Port 45822 is not listening by default. |
| Pair devices; enable requests on A without picking a folder | B sees no folder name and file ops are rejected. Turning sharing off stops listening. |
| A picks a folder; B requests access; test deny, cancel and 60 s timeout | No grant created. After denial, B must wait 30 s. Compare device fingerprints on both ends. |
| A grants one read-only subfolder | B can download, cannot view siblings, write, delete or open a terminal. |
| Change to 1-hour read/write; B edits while A saves another local edit first | B sees conflict; saving a copy leaves A’s file untouched. |
| Drop the test network mid-upload and mid-download, then reconnect | Tasks remain under **In progress**; source, uploaded and downloaded SHA-256 match; one entry per task in History. |
| Pause, switch pages, resume, cancel, wait past 10-minute deadline | Page switches never cancel; cancel/timeout stops cleanly without overwriting existing files. |
| Edit source file or revoke grant mid-upload | Transfer stops, host audit records the outcome, and B cannot keep writing under the old grant. |
| Host app subscribes to [workspace changes](../dev/ADAPTER_SPEC.en.md#watch-remote-edits); B renames; A revokes the app during a waiting poll; B saves again | First event is a single `rename` with old and new paths; after revocation no further events arrive while B’s folder grant keeps working. |
| Enable terminal requests; test deny, single approval, resize, `Ctrl+C`, disconnect, and missing Docker/image | Starts only after approval; reconnect requires fresh approval; refuses when engine/image checks fail. |
| Change shared folder, unpair, restart, turn sharing off | Old grants and active terminals end; session grants expire on exit; port closes when sharing turns off. |

## Same-Mac dual-process records

On 2026-12-25 and 2026-12-26, two independent Tauri processes were tested on one Mac with isolated identities, pairings and data directories over TCP loopback (covering disconnect recovery on chunk 2 of a 3,145,744-byte file matching SHA-256 `295b0e52f26760e15dab5e53f702aaeefc5dc234a5344145ee7278df05e3ffc1`, legacy-config upgrade defaults, read-only → read/write transitions, edit conflicts, Local Bridge notification revocation, and Docker terminal PTY resize / `Ctrl+C` / 5 s disconnect & 30 s denial cooldowns).

Those single-machine runs did not cover two physical machines, real LAN discovery, firewalls, native OS pickers or physical Windows hardware.
