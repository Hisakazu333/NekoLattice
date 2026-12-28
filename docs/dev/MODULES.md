# Code map

If a file arrives with the wrong name, start with the manifest and destination path. If it goes to the wrong machine, start with target selection and the authenticated identity. This index follows those distinctions.

## Rust workspace

| Package | Start here | Responsibility |
| --- | --- | --- |
| `nekolattice-core` | [Domain types](../../crates/nekolattice-core/src/) | Device, configuration, manifest, transfer and error types |
| `nekolattice-protocol` | [Wire types](../../crates/nekolattice-protocol/src/) | Messages, signed session data, validation, bundles and bridge events |
| `nekolattice-network` | [Transports](../../crates/nekolattice-network/src/) | Connection codes, endpoints, TCP and iroh, frame I/O |
| `nekolattice-storage` | [Files](../../crates/nekolattice-storage/src/) | Source traversal, checksums, free space, partial files, imports and safe destination paths |
| `nekolattice-service` | [Workflows](../../crates/nekolattice-service/src/) | Plans, offers, pacing, session coordination, staging and optional workspace operations |
| `nekolattice-desktop` | [Tauri host](../../apps/desktop/src-tauri/src/) | OS integration, app state, command registration, persistent settings and history |
| `nekolattice-sidecar` | [CLI](../../apps/sidecar/src/main.rs) | One-shot transfers, text and plan inspection |

Core and protocol have no dependency on the desktop. Network and storage use core and protocol. The service coordinates both. The network crate uses storage in tests, while production frame handling leaves final writes to storage. The desktop enables the service’s `remote-workspace` feature.

## Desktop entry points

| Question | Code to inspect | Regression tests |
| --- | --- | --- |
| Why is a device missing? | [Discovery](../../apps/desktop/src-tauri/src/discovery.rs), [device model](../../apps/desktop/src/shell/model.ts) | [Trust checks](../../apps/desktop/src-tauri/src/commands/tests/device_trust.rs) |
| Which device receives the files? | [Drop handling](../../apps/desktop/src/dragDrop.ts), [targets](../../apps/desktop/src-tauri/src/commands/transfer_targets.rs) | [Drag and drop](../../apps/desktop/test/dragAndOrganize.test.mjs) |
| Why did an offer need approval? | [Decision](../../apps/desktop/src-tauri/src/commands/receive_decision.rs), [offer processing](../../crates/nekolattice-service/src/offer_acceptance.rs) | [Receive policy](../../apps/desktop/src-tauri/src/commands/tests/receive_policy.rs) |
| Where is a paused transfer kept? | [Send state](../../apps/desktop/src/context/send.ts), [resume plan](../../crates/nekolattice-storage/src/resume.rs) | [Transfer tests](../../apps/desktop/src-tauri/src/commands/tests/transfer.rs) |
| Why is a folder read-only? | [Host controls](../../apps/desktop/src-tauri/src/commands/remote_access_host.rs), [grant checks](../../crates/nekolattice-service/src/workspace/) | [Policy tests](../../crates/nekolattice-service/src/workspace/policy_tests.rs) |
| What happens after a lost upload acknowledgement? | [Workspace tasks](../../apps/desktop/src/context/workspaceTasks.ts), [upload](../../crates/nekolattice-service/src/workspace/copy/upload.rs) | [Loopback](../../apps/desktop/src-tauri/src/commands/tests/workspace_copy.rs) |
| Where are bridge actions run? | [Queue](../../apps/desktop/src-tauri/src/commands/local_bridge/queue/), [runtime](../../apps/desktop/src-tauri/src/local_bridge_runtime/) | [Idempotency](../../apps/desktop/src-tauri/src/commands/tests/bridge_idempotency.rs) |
| Where do translations live? | [Locale selection and dictionaries](../../apps/desktop/src/i18n/) | [Translation coverage](../../apps/desktop/test/i18n.test.mjs) |

## Making changes

Keep a Tauri command responsible for converting inputs and handing work to the service. A file operation should be testable with a temporary directory, a protocol change with serialized fixtures, and a transfer with two endpoints. Native dialogs, tray behavior and drop targets still need desktop testing.

See [desktop components](modules/NEKODROP.md), [Rust library entry points](modules/NEKOLINK.md), [application integration](modules/OPENNEKO_ECOSYSTEM.md) and [open work by module](modules/MODULE_ROADMAP.md). File-size and review rules are in [AGENTS.md](../../AGENTS.md).
