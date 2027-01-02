# Export and import bundles with Node.js

[简体中文](README.md) · [Bundle spec](../../dev/BUNDLE_SPEC.en.md) · [Local Bridge API](../../dev/ADAPTER_SPEC.en.md)

This [sample script](generic-adapter.mjs) demonstrates how a local app (such as a notes app) packages a project into a bundle, previews an import, and rolls it back using a receipt. Sections 1–4 read and write local files only and do not require the desktop app. Run all commands from the repository root with a supported Node.js version.

Keep output directories outside the source directory. `export` stops if the target directory already exists; pick a new `--bundle-id` on repeat runs and update subsequent paths accordingly.

## 1. Export two files

```sh
node docs/examples/generic-adapter/generic-adapter.mjs export --source docs/bundle-samples/workspace-fragment/files --output target/adapter-demo/exports --bundle-id project-1 --type workspace --name Draft
```

```json
{
  "bundle_root": "target/adapter-demo/exports/project-1",
  "bundle_id": "project-1",
  "bundle_type": "workspace",
  "file_count": 2,
  "total_bytes": 279
}
```

Inspect `bundle.json`, `checksums.json`, `permissions.json` and `files/` inside the output directory against the [ready-made sample](../../bundle-samples/workspace-fragment/). The script skips dot-prefixed entries; `--strip-field account.token` strips specific JSON fields (repeatable) but never scans arbitrary text or follows symlinks safely—choose clean directories without symlinks. `--contains-secrets true` only flags the manifest without removing secrets.

## 2. Dry-run, then import

```sh
node docs/examples/generic-adapter/generic-adapter.mjs import-target --bundle-root target/adapter-demo/exports/project-1 --target-root target/adapter-demo/app --type workspace --conflict-strategy reject --dry-run true
```

On the first run, `plan.state` should be `would_import` (2 files, `receipt_path: null`) without creating the target directory. Then run without `--dry-run true`:

```sh
node docs/examples/generic-adapter/generic-adapter.mjs import-target --bundle-root target/adapter-demo/exports/project-1 --target-root target/adapter-demo/app --type workspace --conflict-strategy reject
```

Note the returned `receipt_path`. Re-running the dry-run now reports `would_conflict`; try `--conflict-strategy rename` or `skip_conflicts`.

## 3. Roll back the import

Replace `RECEIPT_PATH` with the path returned above (keep quotes):

```sh
node docs/examples/generic-adapter/generic-adapter.mjs rollback-target --receipt "RECEIPT_PATH"
```

Unmodified files return `rolled_back` (`removed_file_count: 2`), leaving the exported bundle intact. `rollback-target` verifies target paths, file types and recorded hashes from its own receipt (stopping on `imported_file_missing_changed_or_not_file`, missing hashes, or already-used receipts). Desktop [`bundle.rollback`](../../dev/ADAPTER_SPEC.en.md#import-and-rollback) handles files inside NekoLattice’s own import area with the same content verification ([guide](../../guides/bundles.en.md#undo-an-import)).

## 4. Declare adapter capabilities

```sh
node docs/examples/generic-adapter/generic-adapter.mjs descriptor --type workspace --capability both > target/adapter-demo/adapter.json
node docs/examples/generic-adapter/generic-adapter.mjs validate-descriptor --descriptor target/adapter-demo/adapter.json
node docs/examples/generic-adapter/generic-adapter.mjs app-manifest --descriptor target/adapter-demo/adapter.json --app-id demo.notes --name Notes > target/adapter-demo/app.json
node docs/examples/generic-adapter/generic-adapter.mjs validate-app-manifest --manifest target/adapter-demo/app.json --descriptor target/adapter-demo/adapter.json
node docs/examples/generic-adapter/generic-adapter.mjs resource-plan --manifest target/adapter-demo/app.json --resource-id workspace.default --action export --bundle-id project-1
```

Print step-by-step workflow templates or supported contract values (no network calls):

```sh
node docs/examples/generic-adapter/generic-adapter.mjs workflow --mode roundtrip --bundle-root target/adapter-demo/exports/project-1 --target-device-id paired-example --staged-bundle-id project-1 --type workspace --conflict-strategy rename
node docs/examples/generic-adapter/generic-adapter.mjs workflow --mode full-loop --app-manifest target/adapter-demo/app.json --resource-id workspace.default --source docs/bundle-samples/workspace-fragment/files --output target/adapter-demo/exports --bundle-id project-1 --name Draft --target-device-id paired-example --staged-bundle-id project-1
node docs/examples/generic-adapter/generic-adapter.mjs workflow --mode rollback --bundle-id project-1 --type workspace
node docs/examples/generic-adapter/generic-adapter.mjs contract
```

## 5. Request permission from the desktop host

Generate an authorization request (15-minute `bundle.read` grant):

```sh
node docs/examples/generic-adapter/generic-adapter.mjs request auth --scope bundle.read --request-id preview-1 --ttl-seconds 900 --reason "Preview project files" > target/adapter-demo/auth.json
```

Start your test desktop app, read the local bridge port under **AI & apps → Local bridge**, replace `PORT`, and send the request:

```sh
curl --noproxy 127.0.0.1 --header "Content-Type: application/json" --data-binary @target/adapter-demo/auth.json http://127.0.0.1:PORT/bridge/request
```

Read `authorization_code` in the terminal, verify the app and scopes in the desktop app, enter the code, and revoke the grant when done.

`post` sends a request directly to `127.0.0.1:PORT/bridge/request` and prints the response. Check the port in the desktop app first. This example polls for events without waiting for new ones.

```sh
node docs/examples/generic-adapter/generic-adapter.mjs post events --port PORT --timeout-ms 0
```

### Check the Local Bridge connection

Copy the port shown under **AI & apps → Local bridge**. It can change after a restart.

```sh
node docs/examples/generic-adapter/generic-adapter.mjs diagnose --port PORT
```

This sends one `transfer.status` request to `127.0.0.1:PORT`. It does not scan, follow redirects, request access or print the reply body. A successful read can update the grant’s last-used time. Its expiry and permissions stay the same.

Only `authorized` exits with code 0. It means the reply indicates `transfer.status.read` for `generic.adapter.sample`. The `bundle.read` grant above is separate. The server’s identity remains unverified. The other results exit with code 1 and explain what to check.

- `connection_refused` — check the app and port.
- `timeout` — no complete reply within three seconds.
- `unexpected_response` — the reply was incomplete, invalid, over 64 KiB or did not match the request.
- `needs_authorization` — check the adapter’s transfer status permission.

## 6. Inspect other request payloads

These print JSON locally without contacting the host (`paired-example` and `project-1` are placeholders; pass `--scope` repeatedly when requesting multiple scopes):

```sh
# Sender
node docs/examples/generic-adapter/generic-adapter.mjs request send --bundle-root target/adapter-demo/exports/project-1 --type workspace --target-device-id paired-example --request-id send-1
node docs/examples/generic-adapter/generic-adapter.mjs request events --action-request-id send-1 --limit 20 --timeout-ms 15000
node docs/examples/generic-adapter/generic-adapter.mjs request results --action-request-id send-1

# Receiver
node docs/examples/generic-adapter/generic-adapter.mjs request detail --staged-bundle-id project-1
node docs/examples/generic-adapter/generic-adapter.mjs request import --staged-bundle-id project-1 --type workspace --conflict-strategy reject --request-id import-1
node docs/examples/generic-adapter/generic-adapter.mjs request rollback --bundle-id project-1 --request-id rollback-1
```

`bundle_root` must be a forward-slash relative path resolved against the desktop process’s working directory (absolute paths are rejected). Always use a fresh `request_id` for new actions; after a timeout, query `actions.results` with the original ID before retrying.

## 7. Parse saved responses & run tests

```sh
node docs/examples/generic-adapter/generic-adapter.mjs retry-state --response send.json --action-request-id send-1
node docs/examples/generic-adapter/generic-adapter.mjs cursor --response events.json
node docs/examples/generic-adapter/generic-adapter.mjs event-state --response events.json --action-request-id send-1
node docs/examples/generic-adapter/generic-adapter.mjs action-state --response results.json --action-request-id send-1
node docs/examples/generic-adapter/generic-adapter.mjs receipt-state --response detail.json --bundle-id project-1
```

Run automated tests:

```sh
node --test apps/desktop/test/genericAdapterSample.test.mjs
cargo test -p nekolattice-desktop local_bridge
```

[Bundle spec](../../dev/BUNDLE_SPEC.en.md) · [Local Bridge API](../../dev/ADAPTER_SPEC.en.md) · [Security limits](../../dev/SECURITY.md#local-bridge)
