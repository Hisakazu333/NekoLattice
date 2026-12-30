# Using NekoLattice from a local app

[简体中文](OPENNEKO_ECOSYSTEM.md) · [Local Bridge API](../ADAPTER_SPEC.en.md) · [Generic adapter sample](../../examples/generic-adapter/README.en.md)

Suppose you maintain a notes app and want users to move a project to their other computer. The simplest path is exporting a folder for the user to drop into NekoLattice. If you also want manifests, conflict previews and rollback receipts, use bundles and Local Bridge.

## Try one bundle end to end

1. Follow the [samples](../../bundle-samples/) and [bundle spec](../BUNDLE_SPEC.en.md) to export only shareable files—never credentials, caches or private local paths.
2. Test payloads with the [generic adapter sample](../../examples/generic-adapter/README.en.md). Listing devices requires `device.read`; sending requires `bundle.send`.
3. Once the user approves `bundle.send` in the desktop app, submit requests per [ADAPTER_SPEC.en.md](../ADAPTER_SPEC.en.md) and poll `actions.results` by request ID.
4. On the receiver, let the user inspect the plan and import into NekoLattice’s import area; your app remains responsible for schema checks, name conflicts and its own rollback.

Local Bridge never exposes the remote workspace terminal, and `client_id`/`app_kind` are self-declared—read [Local Bridge security limits](../SECURITY.md#local-bridge) before handling sensitive data.

## Integration status of ecosystem projects

| Project | Discussed role | Still needed |
| --- | --- | --- |
| **NekoBuddy** | Send/handoff from mobile share sheets | Mobile file permissions, background handling and mobile interop |
| **NekoPapa** | Run user-approved tasks on another computer | Resource limits, scoped one-off approval, cancellation and result delivery |
| **OpenNeko** | User confirmation for external app actions | Dedicated agent channel and verifiable caller identity |
| **NekoState** | Restore application state across devices | Data model, version migrations and write conflict resolution |

This repository ships the generic adapter sample; product-specific adapters are not bundled yet. Authoritative supported calls live in [bridge_request.rs](../../../crates/nekolattice-protocol/src/bridge_request.rs) and [dispatch.rs](../../../apps/desktop/src-tauri/src/commands/local_bridge/dispatch.rs).
