# Local Bridge and application adapters

[简体中文](ADAPTER_SPEC.md) · [Bundle specification](BUNDLE_SPEC.en.md) · [Project home](../../README.md)

If your app already knows how to export a project, you can write it as a [bundle](BUNDLE_SPEC.en.md) and ask the local NekoLattice desktop app to send it to a paired device. The receiver decides whether to import it; NekoLattice never opens another app’s database, installs plugins or merges notes on its own.

The examples below use a `workspace` bundle. To try the flow locally in a temporary directory first, see the [runnable generic adapter sample](../examples/generic-adapter/README.en.md).

## Connect to the local host

Read the active address under **AI & apps → Local bridge** in the desktop app. The [listener](../../apps/desktop/src-tauri/src/local_bridge_runtime.rs) binds to `127.0.0.1` only, probing up to 20 ports starting at `45921` (the port may change across restarts).

Send `POST /bridge/request` with a UTF-8 JSON body containing `kind` and `payload`. Include `Content-Length`; headers cap at 16 KiB and bodies at 64 KiB (keep large files on disk). HTTP status reflects transport delivery; check `status` and action records for business outcomes.

## Request authorization

Reading bundle details only requires `bundle.read`:

```json
{
  "kind": "authorization.request",
  "payload": {
    "request_id": "access-demo",
    "client": {
      "client_id": "generic.adapter.sample",
      "display_name": "Generic Adapter Sample",
      "app_kind": "generic"
    },
    "requested_scopes": [
      "bundle.read"
    ],
    "reason": "Preview project files",
    "ttl_seconds": 900
  }
}
```

1. Choose a stable `client_id` (1–80 ASCII letters, digits, `_`, `-` or `.`) and reuse the same `client` object (`client_id`, `display_name`, `app_kind`) on every call, with a fresh `request_id` per request.
2. When `pending_auth` returns, show `authorization_code` to the user so they can verify the app name, reason, expiry and scopes in NekoLattice and enter the code. Never log the code. If a normal call returns `pending_auth` without a code, issue `authorization.request` first.
3. Retry the operation after approval. Grants match on `client_id`, `app_kind`, scope and expiry; subsequent calls do not resend the code.

`requested_scopes` must be non-empty and unique. `ttl_seconds` accepts `1..=604800` (default `900`), counted from request time (`authorization_expires_at_ms`). The host keeps one pending authorization request at a time; a new one replaces the previous pending request. Unexpired approved grants survive restarts and can be revoked anytime under **AI & apps**.

> [!IMPORTANT]
> `client_id` and `app_kind` are self-declared by local processes—another local process sending the same fields can reuse an active grant. Never proxy the bridge onto the LAN, and do not assume every write pops up a confirmation dialog: the [background worker](../../apps/desktop/src-tauri/src/commands/local_bridge/queue/worker.rs) executes already-authorized requests directly.

## Request reference

Every request includes `request_id` and `client`. See [bridge_request.rs](../../crates/nekolattice-protocol/src/bridge_request.rs) for exact schemas and [dispatch.rs](../../apps/desktop/src-tauri/src/commands/local_bridge/dispatch.rs) for scope checks.

| `kind` | Required scope | Key fields & behavior |
| --- | --- | --- |
| `authorization.request` | Local user confirmation | `requested_scopes`, `reason`, optional `ttl_seconds` |
| `devices.list` | `device.read` | Pass `trusted_only: true`. Returns paired devices (plus staged bundle summaries if `bundle.read` is also granted). |
| `transfer.status` | `transfer.status.read` | Current transfer state (may be empty when idle). |
| `bundle.detail` | `bundle.read` | `staged_bundle_id`. Inspect import plan, conflicts and receipt state. |
| `bundle.send` | `bundle.send` | `bundle_root`, `bundle_type`, `target_device_id`, `require_trusted_device` (target must be paired). |
| `bundle.import` | `bundle.import.request` | `staged_bundle_id`, optional `expected_bundle_type` and `conflict_strategy`. |
| `bundle.rollback` | `bundle.import.request` | `bundle_id`. Rolls back only the import active when queued. |
| `events.poll` | Matching read/action scope | Optional `after_event_id`, `action_request_id`, `limit`, `timeout_ms`. [Workspace events](#watch-remote-edits) require explicit opt-in. |
| `actions.results` | Matching action scope | Query by `action_request_id`, or `after_claimed_at_ms` + `limit`. |

## Send and query results

Sending requires `bundle.send` and a real `target_device_id` from `devices.list`. `bundle_root` must be a [validated forward-slash relative path](../../crates/nekolattice-protocol/src/bridge_request.rs) without `..`, drive letters or leading `./`. [Preflight](../../apps/desktop/src-tauri/src/commands/local_bridge/queue/preflight.rs) resolves it relative to the **desktop process’s working directory** (which may differ from a terminal’s working directory).

```json
{
  "kind": "bundle.send",
  "payload": {
    "request_id": "demo-send",
    "client": {
      "client_id": "generic.adapter.sample",
      "display_name": "Generic Adapter Sample",
      "app_kind": "generic"
    },
    "target_device_id": "paired-example",
    "bundle_root": "target/adapter-demo/exports/project-1",
    "bundle_type": "workspace",
    "require_trusted_device": true
  }
}
```

`pending_runtime` means the action was queued, not yet delivered. Sensitive bundle types require a trusted device. Sending reports transfer completion only; importing on the receiver is a separate action.

```json
{
  "kind": "actions.results",
  "payload": {
    "request_id": "status-1",
    "client": {
      "client_id": "generic.adapter.sample",
      "display_name": "Generic Adapter Sample",
      "app_kind": "generic"
    },
    "action_request_id": "demo-send",
    "after_claimed_at_ms": null,
    "limit": 10
  }
}
```

`status-1` identifies this query; `demo-send` is the tracked action. Prefer `lifecycle_status` (`queued` / `running` vs terminal `succeeded` / `failed` / `conflict` / `cancelled`) and keep raw `status` / reasons for diagnostics.

### Timeouts and idempotency

Save your `request_id` and payload before sending, importing or rolling back. After an HTTP timeout, query `actions.results` first. While the host still holds the queued item or result, repeating the same caller, kind, `request_id` and payload returns the existing record; reusing a `request_id` with different parameters returns `conflict`.

The queue and result buffers each hold up to 128 in-memory entries. After a restart or eviction, an empty lookup does not mean the action never ran—check the peer or receipt before retrying ([idempotency tests](../../apps/desktop/src-tauri/src/commands/tests/bridge_idempotency.rs)).

### Polling events

```json
{
  "kind": "events.poll",
  "payload": {
    "request_id": "watch-1",
    "client": {
      "client_id": "generic.adapter.sample",
      "display_name": "Generic Adapter Sample",
      "app_kind": "generic"
    },
    "after_event_id": null,
    "action_request_id": "demo-send",
    "limit": 20,
    "timeout_ms": 15000
  }
}
```

- `limit` accepts `1..=100` (default `50`); `timeout_ms` accepts `0..=30000` (set your HTTP timeout longer than `timeout_ms`).
- [Events](../../crates/nekolattice-protocol/src/bridge_event.rs) include `transfer.updated`, `bundle.received`, `bundle.send.preflight` and `action.updated`, filtered by granted scopes. Pass `events_next_after_id` as the next `after_event_id`; drain while `events_has_more` is true. If `events_cursor_state` is `missing`, reset from a cursorless poll and reconcile via `actions.results`.
- The host keeps up to 256 in-memory events (cleared on restart).

### Watch remote edits

Local editors can prompt users to reload when a shared file changes remotely. Request `["workspace.changes.read"]` via `authorization.request`, wait for user approval under **AI & apps**, then poll with the same `client`:

```json
{
  "kind": "events.poll",
  "payload": {
    "request_id": "watch-workspace-1",
    "client": {
      "client_id": "generic.adapter.sample",
      "display_name": "Generic Adapter Sample",
      "app_kind": "generic"
    },
    "include_workspace_changes": true,
    "timeout_ms": 15000
  }
}
```

Example `workspace.changed` entry after renaming `notes/draft.md`:

```json
{
  "kind": "workspace.changed",
  "payload": {
    "event_id": "workspace:1798246800123:7",
    "operation": "rename",
    "previous_path": "notes/draft.md",
    "path": "notes/review.md",
    "changed_at_ms": 1798246800123
  }
}
```

- `path` is relative to the host’s selected shared root with `/` separators (even when a peer was granted only the `notes` subfolder). Only `rename` carries `previous_path`; other operations are `save`, `upload`, `create_directory` and `delete`.
- Only committed remote workspace mutations emit events (uploads emit once after publication; reads, staging chunks, conflicts, denials and local edits do not).
- A text save emits `save` only when it creates a file or changes its contents. A retry that finds the requested content already on disk still succeeds and is audited without emitting a second change event.
- Pass `include_workspace_changes: true` on every poll and omit `action_request_id`. Ordinary transfer scopes do not grant workspace notifications.
- The scope covers the local shared workspace across peers, includes filenames only (never file contents, absolute paths or peer IDs), does not grant file read/write permission, never replays pre-grant events, and requires re-requesting after revocation or expiry.
- Persist your cursor as in [Polling events](#polling-events); after a host restart or expired cursor, recheck files using your app’s own permissions and prompt before overwriting unsaved edits.

[Change publisher](../../crates/nekolattice-service/src/workspace/changes.rs) · [Authorization & revocation tests](../../apps/desktop/src-tauri/src/commands/tests/bridge_workspace_changes.rs)

## Import and rollback

On the **receiver**, request `bundle.read` and `bundle.import.request`, then call `bundle.detail` with the staged bundle ID. Default `reject` stops on conflict; after the user picks `rename` or `skip_conflicts`, submit a new `request_id`:

```json
{
  "kind": "bundle.import",
  "payload": {
    "request_id": "import-1",
    "client": {
      "client_id": "generic.adapter.sample",
      "display_name": "Generic Adapter Sample",
      "app_kind": "generic"
    },
    "staged_bundle_id": "sample_workspace_fragment",
    "expected_bundle_type": "workspace",
    "conflict_strategy": "reject"
  }
}
```

Imports land in NekoLattice’s own import area; moving data into a third-party app’s directory needs that app’s own permissions and recovery flow.

Before calling `bundle.rollback`, check `bundle.detail` and expose rollback only when `can_request_rollback` is true. On `bundle_rollback_blocked`, inspect `rollback_blocking_reason` instead of auto-retrying:

| Reason | Suggested handling |
| --- | --- |
| `imported_file_modified`, `imported_file_unverified` | File changed or could not be verified; ask the user to inspect the import area. |
| `destination_missing`, `imported_file_missing` | Folder or file missing; do not treat as rolled back. |
| `receipt_unverified` | No verifiable receipt; leave files intact. |
| `import_changed` | A newer import exists for the same bundle ID; refresh details and reconfirm. |
| `no_imported_files`, `already_rolled_back` | Nothing was written or rollback already finished. |

```json
{
  "kind": "bundle.rollback",
  "payload": {
    "request_id": "undo-1",
    "client": {
      "client_id": "generic.adapter.sample",
      "display_name": "Generic Adapter Sample",
      "app_kind": "generic"
    },
    "bundle_id": "sample_workspace_fragment"
  }
}
```

See [conflict and rollback limits](BUNDLE_SPEC.en.md#lifecycle-receive-to-rollback).

## Adapter descriptors and app manifests

The sample tool also defines two local descriptor schemas used for validation and planning (they never cause the desktop app to execute third-party commands automatically):

- `nekolink.adapter.v1`: `adapter_id`, `display_name`, `app_kind`, `client`, `bridge`, `runtime`, `transactions`, `bundle_types`, `security`
- `nekolink.adapter.app_manifest.v1`: `app_id`, `display_name`, `app_kind`, `adapter_id`, `resources`, `safety`

`runtime` declares command names and `argv` arrays for `export_bundle`, `import_bundle` and `rollback_import` (avoid absolute paths, shell strings and interpolation). `resources` maps logical resource IDs—never machine-specific paths—and marks `skill`, `session`, `workspace` and `agent_profile` as `sensitive: true` and `requires_trusted_device: true`. See the [generic adapter sample](../examples/generic-adapter/README.en.md) to generate and validate complete manifests.
