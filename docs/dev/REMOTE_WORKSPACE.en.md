# Share a folder

[简体中文](REMOTE_WORKSPACE.md) · [Transfer guide](../guides/transfer.en.md) · [Project home](../../README.md)

Both computers need to be paired, run NekoLattice v0.2.0 or newer (`workspace_v2`), and sit on the same LAN. If you only need to send files, use [ordinary file transfer](../guides/transfer.en.md) instead of enabling sharing.

Suppose you are on a Mac and want to edit a file inside `Projects/Design` on a Windows PC. Windows is the host (sharer) and the Mac is the client.

## Pick a folder on Windows

1. Open **Settings → Local sharing → Allow access requests**. This switch starts off on fresh installs and upgrades from older versions.
2. Choose `Projects`, or pick `Design` directly. Use a dedicated working folder; disk roots, the app config folder and its parent/child directories cannot be shared. Cancelling the picker keeps the previous setting.
3. The Mac still sees no filenames yet. You can grant access directly under **Device permissions**, or wait for the Mac to send a request.

Enabling requests listens on LAN TCP port `45822`. Turning sharing off stops listening and revokes existing grants. Do not forward this port to the public internet.

## Request access from the Mac

In **Remote workspace**, select the Windows computer and request the access level you need. You can include a short note (for example, "Edit README in Design").

Back on Windows, compare the device fingerprints on both computers. Click the fingerprint on the device page to expand the full SHA-256 in four-character groups or copy the raw value. To expose only `Design`, pick that subfolder when approving. Each device has at most one active grant scope at a time.

| Level | Allowed actions |
| --- | --- |
| Read-only (default) | Browse, read, download |
| Read & write | Also create, edit, rename and upload |
| Read, write & delete | Also delete files |

Write access modifies the original files—keep backups, especially if more than one person edits at once. Unpaired devices, paired-only devices and unapproved requests cannot browse any folder.

Requests expire after 60 seconds. After a denial, wait 30 seconds before requesting again. Each peer may keep one pending request, and the host handles up to 16 at a time.

## When a grant ends

Click the permission button at the top of the workspace view to see remaining time and expiry conditions.

- **This session** (default) ends when the host app quits. Closing the window while the app remains running in the tray keeps the grant active.
- **1 hour** counts from approval and syncs against the host’s clock. Older hosts that omit a deadline show an unknown expiry.
- **Standing** persists across restarts. Both standing grants and delete access require a second confirmation.

To revoke early, use the top access banner or **Device permissions** on Windows. Changing permissions, replacing or removing the shared folder, turning sharing off, or unpairing invalidates old grants. After re-approving, reopen the folder on the Mac. Files already downloaded to the Mac are never deleted remotely.

## Edit and copy files

**Edit a text file.** Select a text file in the list, make your changes and click **Save**. The editing limit is 256 KiB. If the file also changed on Windows, compare both versions and choose to keep the remote version, overwrite explicitly, or save a copy. If access is revoked mid-edit, copy your unsaved draft before leaving.

**Upload or download.** Uploading picks one regular file; downloading picks a local destination folder. If a file with the same name already exists at the destination, rename it or pick another folder. One workspace file picker can be open at a time, and up to 8 file copies can run concurrently.

**Progress and disconnects.** Click the progress indicator or open **In progress**. Switching pages does not cancel a task. Progress includes both transfer and readback verification, reaching 100% only after publication succeeds. Transfers retry automatically after disconnects and support manual retry, pause and cancel. Final atomic publication cannot be cancelled.

- Each retry window lasts up to 10 minutes (pausing does not extend the deadline). Keep the app running, the grant valid, and the source file untouched.
- When talking to an older host without upload resume, check the destination folder manually before resending if an interruption hid the final acknowledgment.
- Each job appears once in **History**. To upload again, re-pick the file in the workspace. Downloaded text files are never auto-copied to the clipboard.

## Use the isolated terminal

Terminal access starts off. Even with file access, the host must enable **Allow terminal requests** and approve every session individually. **`/workspace` inside the terminal is an empty temporary directory**—it cannot see your shared folder, and temporary files disappear on exit.

The host needs a local Docker engine that runs Linux containers and the pinned image pulled in advance:

```sh
docker pull alpine@sha256:469c9ea410b9215eaee7976ba6c0639039b444be8e5d638f7abbada189971eb2
```

The app never pulls the image automatically. If the engine, image or isolation settings fail checks, terminal requests stay blocked. One session runs at a time using Alpine `sh`, with window resizing and `Ctrl+C`.

Either side can disconnect. After a manual disconnect, wait 5 seconds before requesting again; after a denial, wait 30 seconds. Every reconnect requires fresh approval.

Sessions close automatically when the grant ends, after 20 seconds without polling, after 5 minutes without input, or at 30 minutes total.

## Review access logs

On the host, open **Settings → Local sharing** to filter by device, fingerprint, file or outcome. Up to 500 entries are kept locally on the host only. Renames record both old and new paths; sequential reads coalesce; uploads log once published; denials and conflicts are recorded individually.

Logs may contain sensitive filenames, but never file contents, request notes or terminal I/O. Clearing logs does not revoke grants. If persisting the journal fails, stop sharing, repair storage and review active grants before re-enabling.

## Notify a local editor of remote changes

An editor can integrate with [Local Bridge workspace notifications](ADAPTER_SPEC.en.md#watch-remote-edits). Approve the request under **AI & apps** so the editor receives events for remote saves, uploads, new directories, renames and deletions (relative path and timestamp only, never file contents).

This permission applies to the entire shared folder and is not cleared when changing the shared folder or revoking a single peer. To stop notifications, revoke **Workspace change notifications** for that app under **AI & apps**.

[Security & recovery](SECURITY.md#remote-workspace) · [Wire protocol](PROTOCOL.md) · [Two-computer test procedure](../testing/REMOTE_WORKSPACE.en.md)
