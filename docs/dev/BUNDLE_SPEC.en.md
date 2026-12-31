# Bundle specification v1

[简体中文](BUNDLE_SPEC.md) · [User guide](../guides/bundles.en.md) · [Project home](../../README.md)

A bundle is a directory. In the [workspace sample](../bundle-samples/workspace-fragment/), the actual payload handed to an app is just `workspace.json` and `notes.md` (279 bytes total). The three root metadata files are used for preview and verification and do not count toward that payload size.

```text
workspace-fragment/
├── bundle.json
├── checksums.json
├── permissions.json
└── files/
    ├── notes.md
    └── workspace.json
```

For desktop usage, see [Send and undo bundles](../guides/bundles.en.md). When writing an exporter, start by copying a sample into a temp directory, editing payload files, and recomputing sizes and SHA-256 digests.

## bundle.json

```json
{
  "schema": "nekolink.bundle.v1",
  "bundle_id": "sample_workspace_fragment",
  "bundle_type": "workspace",
  "display_name": "draft_workspace_fragment",
  "source_app": "Generic Agent App",
  "created_at": "2026-06-16T00:00:00Z",
  "sender": {
    "device_id": "neko-device-sample",
    "device_name": "Sample Device",
    "fingerprint": "sha256:sample"
  },
  "compatibility": {
    "min_nekolink_version": 1,
    "required_capabilities": ["bundle_transfer"]
  },
  "summary": {
    "file_count": 2,
    "total_bytes": 279
  },
  "files": [
    {
      "path": "files/workspace.json",
      "size": 153,
      "sha256": "f2c30d5f88b0fb555c12e93eda83cd00d6c925b751d7f405edb4745e51a0dfa9",
      "role": "manifest"
    },
    {
      "path": "files/notes.md",
      "size": 126,
      "sha256": "76af86c10b9ea8acdb190a1bfd92f12c41c9e9c1953992f1c1683d631010dac4",
      "role": "payload"
    }
  ]
}
```

- `schema` must be `nekolink.bundle.v1`. `bundle_id` becomes the staging directory name—prefer ASCII letters, digits, `_` and `-`. Staging validates it as a single safe cross-platform directory name ([rules](../../crates/nekolattice-protocol/src/transfer.rs)), rejecting empty values, leading/trailing whitespace, path separators, `..`, Windows reserved names and the internal receipt directory name.
- `display_name`, `source_app`, `created_at` (UTC) and all `sender` fields must be non-empty. `sender` is self-declared inside the bundle; trust decisions always rely on the [authenticated transport session](SECURITY.md#identity-and-pairing).
- `compatibility.min_nekolink_version` must be positive and `required_capabilities` non-empty. Importing apps remain responsible for checking their own payload schema version.
- Every entry in `files` needs `path`, byte `size`, 64-hex `sha256` and non-empty `role`; `summary` counts and total bytes must match `files`.

## Types and permissions

| `bundle_type` | Declared scope | Sample |
| --- | --- | --- |
| `skill` | `skill.install` | [skill-basic](../bundle-samples/skill-basic/) |
| `session` | `session.import` | [session-summary](../bundle-samples/session-summary/) |
| `workspace` | `workspace.import` | [workspace-fragment](../bundle-samples/workspace-fragment/) |
| `agent_profile` | `agent_profile.import` | [agent-profile](../bundle-samples/agent-profile/) |
| `config_snapshot` | `config.import` | [config-snapshot](../bundle-samples/config-snapshot/) |

A `workspace` bundle is a static file copy—receiving it never grants [remote workspace](REMOTE_WORKSPACE.en.md) access, and bundle scopes never grant [Local Bridge](ADAPTER_SPEC.en.md) permissions.

### permissions.json

```json
{
  "requested_scopes": ["workspace.import"],
  "writes": [
    {
      "target": "agent.workspaces",
      "mode": "manual_import"
    }
  ],
  "secrets": {
    "contains_secrets": false,
    "redacted_fields": []
  }
}
```

`requested_scopes` must be non-empty (values from the table above). `writes[].target` is an app-defined logical target, never a raw local filesystem path. `mode` accepts `create_only` or `manual_import`. Bundles missing `permissions.json` or declaring `contains_secrets: true` are save-only.

Exporters must strip credentials, private keys, cookies and private paths themselves; `redacted_fields` may list stripped fields. Setting `contains_secrets: false` does not run automated secret scanning.

### checksums.json

```json
{
  "algorithm": "sha256",
  "files": {
    "files/workspace.json": "f2c30d5f88b0fb555c12e93eda83cd00d6c925b751d7f405edb4745e51a0dfa9",
    "files/notes.md": "76af86c10b9ea8acdb190a1bfd92f12c41c9e9c1953992f1c1683d631010dac4"
  }
}
```

`algorithm` must be `sha256`, and paths/digests must match `bundle.json` entry for entry over raw file bytes (changing LF to CRLF changes the digest). A matching digest only proves consistency with the manifest; v1 has no separate publisher signature.

## What gets rejected

[Bundle detection](../../crates/nekolattice-storage/src/bundle/detect.rs) validates the manifest, checksum index and files on disk:

- Root entries are limited to `bundle.json`, `checksums.json`, optional `permissions.json` and `files/`. Payload entries must be regular files under `files/`; missing files, undeclared files, length/hash mismatches and symlinks are rejected.
- Paths use `/` and reject absolute paths, empty segments, `.`, `..`, backslashes, control chars, Windows reserved names, trailing spaces/dots and `< > : " | ? *` ([validation rules](../../crates/nekolattice-protocol/src/transfer.rs)).
- Unrecognized types, versions or scopes in [bundle protocol types](../../crates/nekolattice-protocol/src/bundle.rs) cannot be imported.

## Lifecycle: receive to rollback

**Receiving.** Bundles travel over the ordinary file transfer protocol. [Staging orchestration](../../crates/nekolattice-service/src/bundle_staging.rs) checks the session mode: `legacy_plain` stays an ordinary directory; all types except `config_snapshot` require an authenticated encrypted session (otherwise `sensitive_bundle_requires_authenticated_session`). TCP and iroh apply the same rules; public n0 relays forward ciphertext while seeing IP addresses and connection times.

**Staging.** [Manual packaging](../../crates/nekolattice-storage/src/bundle/manual.rs) refuses to overwrite an existing output directory. [Receive staging](../../crates/nekolattice-storage/src/bundle/staging.rs) copies into an isolated directory, validates everything, and publishes atomically. When replacing an existing `bundle_id`, the old copy is swapped out only after the new one is verified; if restoration fails, the old copy is preserved under `.stage-*/previous/` for manual inspection. [Expiry cleanup](../../apps/desktop/src-tauri/src/commands/bundles.rs) prunes staged copies older than 14 days and skips directories whose name disagrees with `bundle_id`.

**Importing.** The desktop writes only into its own local import area; moving data into another app remains that app’s responsibility. [Import strategies](../../crates/nekolattice-storage/src/bundle/import.rs):

| Strategy | When target exists | Write behavior |
| --- | --- | --- |
| `reject` (default) | Reject | Write to temp dir, then rename |
| `rename` | Pick a new directory | Write to temp dir, then rename |
| `skip_conflicts` | Keep existing files | Verify copies, then move into free paths; stops if a target appears mid-copy |

**Import receipts.** Listing previews may reuse verified digests for up to 60 seconds (up to 2,048 entries). Previews recheck files modified in the last two seconds or dated in the future. Two writes of the same size can share a timestamp. Actual import, rollback and cleanup always re-verify files. Each import writes a [local receipt](../../crates/nekolattice-storage/src/bundle/receipt.rs) (`nekodrop.bundle.import_receipt.v2`) under `.nekodrop_import_receipts` recording written file SHA-256s, skipped paths and created directories. Legacy v1 receipts stay viewable without guessing original hashes; corrupt receipts block older receipts for the same bundle ID without affecting other bundles.

**Rollback.** [Rollback](../../crates/nekolattice-storage/src/bundle/rollback.rs) checks every recorded file first and stops if any file is missing, modified, symlinked or unverified. Passed files are quarantined to a temp directory, rechecked, and the receipt is renamed with `.rolled-back` so it cannot be replayed. Only empty directories created during that import are pruned. If recheck fails, files are restored where possible (or reported by temp path if occupied).

## Verify samples

```sh
node --test apps/desktop/test/bundleSamples.test.mjs
cargo test -p nekolattice-protocol bundle
cargo test -p nekolattice-storage bundle
cargo test -p nekolattice-service bundle_staging
```
