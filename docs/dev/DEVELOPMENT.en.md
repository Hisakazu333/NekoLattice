# Local development

[简体中文](DEVELOPMENT.md) · [Code map](MODULES.md) · [Project home](../../README.md)

Run all commands from the repository root. Use Tauri when working on desktop UI or native integration. To inspect transfers without starting the desktop app, use the [CLI loopback exercise](#test-a-transfer-on-one-machine).

## Run the desktop app

Install Rust stable, the latest patch release of Node.js 22 LTS, and npm. Install platform dependencies per the [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/): Xcode Command Line Tools on macOS, MSVC Build Tools and WebView2 on Windows. Linux CI packages are listed in [ci.yml](../../.github/workflows/ci.yml).

```sh
npm ci
npm run tauri dev
```

Tauri launches Vite and opens the desktop window (default dev URL `http://127.0.0.1:1420`). If startup fails with port in use, check for another running dev instance. Running `npm run dev` alone only opens a browser page without local receiving, native file pickers or system tray support.

Debugging writes device identity, paired records and transfer history to your user data folder. Use a separate OS test user or isolated profile, keep test files in temporary folders, and avoid sharing a profile between a dev build and an installed release.

### Trace a UI change

For example, to inspect the **Choose files** button, start at [SendColumn.tsx](../../apps/desktop/src/pages/device/SendColumn.tsx), follow clicks through [shell/actions.ts](../../apps/desktop/src/shell/actions.ts) into [context/composer.ts](../../apps/desktop/src/context/composer.ts), and check the native picker in [path_dialog.rs](../../apps/desktop/src-tauri/src/commands/path_dialog.rs). Cancelling the picker must leave existing drafts untouched.

Match layout and colors against the [desktop prototype](../prototypes/README.en.md). Pass Simplified Chinese keys into `t()` and add matching entries across all other locales. See [desktop conventions](../../apps/desktop/AGENTS.md) and the [code map](MODULES.md).

## Test a transfer on one machine

These commands bind to loopback only. The CLI receiver accepts one transfer automatically and exits—use an empty directory and do not treat it as an interactive desktop receiver.

Inspect a file manifest and note `LICENSE`’s size and SHA-256:

```sh
cargo run --locked -p nekolattice-sidecar -- plan LICENSE
```

In terminal 1, create an empty directory and start receiving:

```sh
mkdir lattice-test-inbox
cargo run --locked -p nekolattice-sidecar -- receive 127.0.0.1:0 lattice-test-inbox
```

Port `0` picks an ephemeral port. Replace `49152` below with the printed `listening=127.0.0.1:…` port in terminal 2:

```sh
cargo run --locked -p nekolattice-sidecar -- send 127.0.0.1:49152 LICENSE --limit 1024
```

The receiver should print `received files=1` and `verified=true` with a digest matching `plan`. Run the receiver again to test quick text (replace `CONNECTION_CODE` with the printed `code=` value, keeping quotes):

```sh
cargo run --locked -p nekolattice-sidecar -- text "CONNECTION_CODE" "hello from NekoLattice"
```

`--limit` is in KB/s (`0` or omitted = unlimited). Text messages cap at 2 MiB and the sidecar cleans up temporary text files after sending.

### Test cross-network connections

```sh
cargo run --locked -p nekolattice-sidecar -- receive-iroh lattice-test-inbox
```

This creates the directory if needed, prints an iroh receive code, handles one connection and exits. It rejects pairing requests and skips interactive confirmation, so use it only in controlled tests. Direct mode is the default; `--relay` enables the public n0 relay (forwards ciphertext only, sees IP addresses and connection times).

With `--relay`, the CLI waits up to five seconds for a relay address. If none is available, it exits with an error without printing a receive code.

To test desktop cross-network receive codes, run two separate desktop instances—CLI `receive-iroh` does not handle the desktop encrypted session handshake.

When sending to an iroh code, the CLI waits for QUIC to acknowledge the bytes before it exits. An older receiver may exit before sending its last acknowledgment. If the sender reports a lost connection, check for `verified=true` on each received file before retrying.

## Run checks

Quote file globs when running Node tests (Node 25 rejects directory arguments):

```sh
npm run build
node --test "apps/desktop/test/*.test.*" "scripts/*.test.mjs"
```

With Chrome and Python `playwright` installed locally, run browser UI scripts after `npm run build`:

```sh
python3 apps/desktop/test/browser/check_desktop.py
python3 apps/desktop/test/browser/check_activity.py
python3 apps/desktop/test/browser/check_imports.py
python3 apps/desktop/test/browser/check_recovery.py
```

These load `apps/desktop/dist` with mocked Tauri fixtures and never read your real pairings or send files:

- `check_desktop.py`: transfer drafts, bundles, receive codes, history, sharing toggle, shortcuts and 10-locale layout checks at 940 × 640.
- `check_activity.py`: request expansion, pairing confirmation, authorization codes, transfer controls, queue counts and prototype parity.
- `check_imports.py`: conflict handling, staged deletion/cancel, import directory, rollback confirmation and 10-locale checks.
- `check_recovery.py`: manual/auto text copy, read-only grants, draft preservation on failed saves and conflict review.

Native file pickers, system clipboard, drag-and-drop and real transfers still require testing in Tauri.

Rust workspace checks:

```sh
cargo fmt --all --check
cargo clippy --workspace --all-targets
cargo test --workspace
```

For protocol or network changes, record both ends’ results and SHA-256 checksums. See the [large-file test matrix](../testing/LARGE_FILE_TRANSFER_MATRIX.md) and [remote workspace tests](../testing/REMOTE_WORKSPACE.en.md).

Dependency audits (requires network):

```sh
npm audit --omit=dev
npm run security:audit
```

For doc-only changes, verify links, commands and versions, preview rendering and run `git diff --check`. Read [CONTRIBUTING.md](../../CONTRIBUTING.md) before opening a PR.

## Local packaging

| Target | Command |
| --- | --- |
| macOS app | `npm run package:desktop` |
| macOS DMG | `npm run package:desktop -- --dmg` |
| Windows NSIS | `npm run package:windows -- -Bundles nsis` |
| Windows NSIS & MSI | `npm run package:windows` |

Package on the target OS; outputs land in timestamped folders under `release/desktop/`. On macOS `--dmg` removes the duplicate `.app` copy inside the build output. See [package-windows.ps1](../../scripts/package-windows.ps1) for Windows options.

Local builds never create a GitHub Release. Before tagging, the owner updates `Cargo.toml` (+ `Cargo.lock`), `apps/desktop/src-tauri/tauri.conf.json` and `apps/desktop/package.json` (+ `package-lock.json`), updates [CHANGELOG.md](../../CHANGELOG.md), writes bilingual [release notes](../release-notes/), and runs:

```sh
node scripts/check-release.mjs v0.2.1
node scripts/check-release.mjs v0.2.1 ./installers
```

The [release workflow](../../.github/workflows/release.yml) runs the same check before generating `SHA256SUMS.txt` and aborts on missing notes, version mismatches, missing/empty installers or unexpected files.
