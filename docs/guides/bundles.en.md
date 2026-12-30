# Send and undo bundles

[简体中文](bundles.md) · [Transfer guide](transfer.en.md) · [Project home](../../README.md)

A bundle packages files together with their source, type and checksums so the receiver can inspect it before deciding whether to import. Both computers need NekoLattice v0.2.0 or newer. If you only want to send a few photos or a document, use [ordinary file transfer](transfer.en.md).

## Send

1. Put only the files you want to share into a clean folder. Remove passwords, tokens, browser data and private keys first.
2. Select a paired computer in the sidebar and open **… → Package as bundle…** next to the Send button.
3. Choose or drop the source folder, enter a name and source app, and pick the bundle type. To send directly to this device, click **Package & send**.

If you also want to attach a note or extra files, click **Add to transfer** instead, or start from **New transfer → Bundle**. Packaging copies the source files, so packaging the same folder again creates a separate copy without affecting queued items.

When sending, ordinary attachments and notes go in the first batch, and each bundle goes in its own batch so the receiver can inspect and import each one separately. If a batch fails, reopening **Draft** shows only that batch and anything still unsent.

Choosing the **Workspace** bundle type sends a static copy of a project folder; it does not grant the other computer remote access to your files.

## After receiving

Under **In progress → Waiting for you**, click the bundle title to check the source app, type, file count and size. The option to delete the staged copy is here too. Confirming an import writes files into NekoLattice’s local import area; another app can then open or import them from there.

| Button | What happens |
| --- | --- |
| Import | Writes files into a new target directory. |
| Rename & import | Creates a new folder alongside the existing one. |
| Skip conflicts | Writes only missing files and leaves existing files untouched. |
| Save only | This bundle cannot be imported (for example, it lacks a permissions declaration). |
| Delete | Removes the staged copy after confirmation while keeping files in your receive folder. |

If files with the same name already exist in the target folder, pick **Rename & import** or **Skip conflicts** on the card. If every file is skipped, the app reports that no files were written.

If an incoming folder arrives as a plain directory with no bundle card, check how it was sent and the versions on both ends. Plaintext transfers are never staged as bundles, and sensitive types require an authenticated encrypted session. See the [bundle specification](../dev/BUNDLE_SPEC.md).

Before deleting a staged copy, the app rechecks its contents and stops if files were added or modified. If another bundle arrives with the same ID and the old staged copy fails verification, the old copy is kept under `.stage-*/previous/` inside the staging area (press `⌘⇧.` in Finder to show hidden folders).

## Undo an import

Open **Settings → Storage & history → Bundle import area** and find the bundle. Click **Open import area** to inspect the imported files, or **Open staging area** to see the received copy (kept for 14 days; the latest import stays visible even after staging expires).

Click **Undo import**, check the bundle name and file count, and confirm (press `Esc` or click **Cancel** to back out). Previously skipped files and folders you created yourself are kept. Files you already copied into another app remain managed by that app.

If any imported file was modified, removed or cannot be verified, the app stops rollback. Older import receipts without recorded hashes also require manual cleanup. Inspect the import area directly and avoid swapping in another file under the same name.
