# Desktop app code guide

[简体中文](NEKODROP.md) · [Code map](../MODULES.md) · [Desktop prototype](../../prototypes/README.en.md)

Start at [main.tsx](../../../apps/desktop/src/main.tsx) to see how the React app mounts, then [App.tsx](../../../apps/desktop/src/App.tsx) for top-level layout. Settings render as an overlay over the main pane so opening settings never cancels active transfers.

## Trace from user action to code

| Action | UI | Next layer |
| --- | --- | --- |
| Pick device / switch page | [Sidebar](../../../apps/desktop/src/shell/Sidebar.tsx) | [Navigation](../../../apps/desktop/src/shell/nav.tsx) |
| Search devices or actions | [Palette](../../../apps/desktop/src/shell/Palette.tsx) | [Device view model](../../../apps/desktop/src/shell/model.ts) |
| Pair or enter receive code | [PairPage](../../../apps/desktop/src/pages/PairPage.tsx) | [Link state](../../../apps/desktop/src/pages/link/) & [ticket parser](../../../apps/desktop/src/pages/pair/ticket.ts) |
| Send files, text or bundles | [SendColumn](../../../apps/desktop/src/pages/device/SendColumn.tsx) | [Send queue](../../../apps/desktop/src/context/send.ts) & [send commands](../../../apps/desktop/src-tauri/src/commands/send.rs) |
| Open a remote folder | [RemotePage](../../../apps/desktop/src/pages/RemotePage.tsx) | [Share probe](../../../apps/desktop/src/shell/remoteShares.ts) & [workspace UI](../../../apps/desktop/src/pages/workspace/) |
| Inspect transfer history | [HistoryPage](../../../apps/desktop/src/pages/HistoryPage.tsx) | [Transfer history](../../../apps/desktop/src-tauri/src/transfer_history.rs) |
| Manage local app grants | [AccessPage](../../../apps/desktop/src/pages/AccessPage.tsx) | [Bridge context](../../../apps/desktop/src/context/bridge.ts) |
| Configure receive & sharing | [Prefs](../../../apps/desktop/src/prefs/Prefs.tsx) | [App config](../../../apps/desktop/src-tauri/src/app_config.rs) |

## Why progress lives outside page state

A user can switch from a shared workspace to **History** mid-upload. React unmounts the workspace view while the Rust host keeps transferring. Pages subscribe to the shared [copy monitor](../../../apps/desktop/src/context/copyMonitor.ts), pass task IDs when cancelling, and pull live state back on return.

[AppContext](../../../apps/desktop/src/context/AppContext.tsx) tracks receiving, pending decisions, pairing and transfer state; [refreshSchedule.ts](../../../apps/desktop/src/refreshSchedule.ts) paces directory, history and diagnostic queries so stale slow responses never overwrite newer UI state.

## Before submitting UI changes

Compare against the [prototype](../../prototypes/README.en.md) and check keyboard nav, cancel paths, empty states, long filenames and narrow windows. On macOS, window dragging relies on `data-tauri-drag-region="deep"` and `core:window:allow-start-dragging` while buttons and scroll areas stay interactive; verify native behavior in `npm run tauri dev`.

The legacy filename `NEKODROP.md` is kept for link compatibility; see [brand migration](../BRAND_MIGRATION.en.md).
