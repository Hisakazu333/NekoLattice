# Desktop interactive prototype

[简体中文](README.md) · [Development guide](../dev/DEVELOPMENT.en.md) · [Project home](../../README.md)

After cloning the repository, open [desktop-panel-a.html](desktop-panel-a.html) directly in a browser—no build or dependencies required. The bottom demo bar switches between macOS and Windows window frames, first-run and daily states, and light/dark themes.

All devices, files, speeds, grants and tasks shown in the prototype are sample data; it never sends files, creates real grants or starts containers. Real desktop code lives in [apps/desktop/src](../../apps/desktop/src), and shipped behavior is tracked in [STATUS.en.md](../product/STATUS.en.md).

## Interactions to try

| Flow | Where to start |
| --- | --- |
| First-run onboarding | Switch to First Run in the demo bar and step from creating the receive folder to receiving a first file. |
| Sending files | Pick an online device and drop files on the drop zone, or start from **Send** on **This computer**. |
| Device fingerprints | Click the fingerprint summary under a device name (4-char groups, copies full raw value). |
| Incoming requests | Expand an incoming item under **In progress** to inspect files and destination; press `Esc` to collapse. |
| App authorizations | Click **View request**, verify app ID and scopes, and enter sample code `418-205`. |
| Switching pages mid-transfer | Start a workspace upload/download, pause/resume under **In progress**, then check **History**. |
| Requesting & managing sharing | Request access under **Remote workspace**; grant subfolders, revoke and inspect access logs under **Settings → Local sharing**. |
| Bundle conflicts & rollback | Inspect a conflicting bundle under **In progress** (`Skip conflicts` / `Rename & import`), and test **Undo import** under **Settings → Storage & history**. |
| Command palette | Press `⌘K` / `Ctrl+K` and search for planned capabilities (only surfaced on explicit search). |

## Visual & motion rules

- Neutral grays for surfaces, cards, text, selections and primary buttons; blue is reserved for signals (active switches, links, focus, progress, badges and pixel halos); amber for waiting-on-you; red for destructive actions; green for short live indicators.
- Contrast floors: ≥ 7:1 for primary/secondary text, ≥ 4.5:1 for muted captions, minimum font size `12px` in both themes (regression-checked by [studioShell.test.mjs](../../apps/desktop/test/studioShell.test.mjs)).
- Motion timings: `120 ms` hover/press, `220 ms` switches/state, `360 ms` page transitions (`cubic-bezier(.22, 1, .36, 1)`), following OS `prefers-reduced-motion` automatically with no in-app motion toggle.

Native file pickers, drag-and-drop, window chrome and real network permissions must still be verified in `npm run tauri dev`.
