# Good places to start contributing

[简体中文](MODULE_ROADMAP.md) · [Product roadmap](../../product/ROADMAP.en.md) · [Open issues](https://github.com/Hisakazu333/NekoLattice/issues)

The [roadmap](../../product/ROADMAP.en.md) tracks product milestones. Below are self-contained module areas suitable for focused patches—check [open issues](https://github.com/Hisakazu333/NekoLattice/issues) first to avoid duplicate work.

## Multi-NIC address selection

[`first_ip_addr`](../../../apps/desktop/src-tauri/src/discovery.rs) picks the first IPv4 address from mDNS resolution, which may be an unreachable VPN or virtual NIC. Capture sanitized interface/reachability cases and add tests for no-IPv4, address change and duplicate-name scenarios without trusting discovered endpoints automatically.

## Large directory transfers

Start from [transfer tests](../../../crates/nekolattice-service/src/tests/transfer.rs). Cover name collisions, partial files and source files edited mid-send, keeping disconnect errors distinct from destination conflicts. Record physical cross-platform runs using the [large-file test matrix](../../testing/LARGE_FILE_TRANSFER_MATRIX.md).

## Remote workspace edge cases

High-value failure windows: losing the acknowledgment right after the last chunk is written, and revoking a grant while jobs are queued. Read [workspace.rs](../../../crates/nekolattice-protocol/src/workspace.rs), [workspaceTasks.test.mjs](../../../apps/desktop/test/workspaceTasks.test.mjs) and [two-machine test steps](../../testing/REMOTE_WORKSPACE.en.md).

## Verifiable local app identity

[Current matching](../../../apps/desktop/src-tauri/src/commands/local_bridge/matching.rs) trusts caller-supplied `client_id`/`app_kind`. Any proposal for verifiable identity should cover initial registration, app updates, lost keys and re-authorization after revocation while keeping clear rejection errors for the [generic adapter sample](../../examples/generic-adapter/README.en.md).

## Protocol compatibility

Before changing [`Envelope`](../../../crates/nekolattice-protocol/src/envelope.rs) or receive codes, save a sanitized legacy fixture and add a compatibility test documenting how older peers behave and ensuring no corrupt files are left behind ([PROTOCOL.md](../PROTOCOL.md) · [brand migration](../BRAND_MIGRATION.en.md)).
