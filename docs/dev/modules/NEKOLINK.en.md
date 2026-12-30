# Rust protocol library

[简体中文](NEKOLINK.md) · [Wire protocol](../PROTOCOL.md) · [Code map](../MODULES.md)

Use `nekolattice_protocol::TransferOffer` in Rust (Cargo crate `nekolattice-protocol`). JSON envelopes on the wire still carry `"protocol": "nekolink"` for cross-version compatibility; see [brand migration](../BRAND_MIGRATION.en.md).

## Follow a transfer offer

1. [`TransferOffer`](../../../crates/nekolattice-protocol/src/transfer.rs) holds transfer ID, root name, file count, total bytes and `TransferOfferFile` entries (`manifest_path`, `size`, `sha256`), validated by `validate()`.
2. [`write_transfer_offer`](../../../crates/nekolattice-network/src/tcp_file/control.rs) wraps the offer in an `Envelope` (`file.offer`); see [PROTOCOL.md](../PROTOCOL.md) for encrypted session framing.
3. The peer replies with `file.accept` (optionally carrying resume offsets verified in [resume.rs](../../../crates/nekolattice-network/src/tcp_file/resume.rs)) or `file.decline`.
4. On encrypted sessions, the receiver returns `transfer.complete` after writing and hashing; [session.rs](../../../crates/nekolattice-service/src/session.rs) verifies the transfer ID and `verified == true`.

## Where other types live

| Area | Definitions | Tests |
| --- | --- | --- |
| Envelopes & kinds | [envelope.rs](../../../crates/nekolattice-protocol/src/envelope.rs) | [control_frames.rs](../../../crates/nekolattice-network/src/tcp_file/tests/control_frames.rs) |
| Identity & pairing | [identity.rs](../../../crates/nekolattice-protocol/src/identity.rs), [pairing.rs](../../../crates/nekolattice-protocol/src/pairing.rs) | [identity.rs](../../../crates/nekolattice-protocol/src/tests/identity.rs) |
| Handshake & traffic frames | [session_handshake.rs](../../../crates/nekolattice-protocol/src/session_handshake.rs), [session_traffic.rs](../../../crates/nekolattice-protocol/src/session_traffic.rs) | [session_negotiation.rs](../../../crates/nekolattice-protocol/src/tests/session_negotiation.rs), [encrypted_frames.rs](../../../crates/nekolattice-network/src/tcp_file/tests/encrypted_frames.rs) |
| Bundle manifests | [bundle.rs](../../../crates/nekolattice-protocol/src/bundle.rs) | [bundle.rs](../../../crates/nekolattice-protocol/src/tests/bundle.rs) |
| Local Bridge requests & events | [bridge_request.rs](../../../crates/nekolattice-protocol/src/bridge_request.rs), [bridge_event.rs](../../../crates/nekolattice-protocol/src/bridge_event.rs) | [bridge.rs](../../../crates/nekolattice-protocol/src/tests/bridge.rs) |
| Workspace grants & ops | [workspace.rs](../../../crates/nekolattice-protocol/src/workspace.rs) | [Remote workspace tests](../../testing/REMOTE_WORKSPACE.en.md) |

## Adding fields safely

Keep a fixture representing an older peer missing the new field, document omitted/`null`/empty semantics, and verify canonical byte order for any signed or session-bound payload. Public re-exports live in [lib.rs](../../../crates/nekolattice-protocol/src/lib.rs).

```sh
cargo test -p nekolattice-protocol
cargo test -p nekolattice-network
cargo test -p nekolattice-service
```

To add a new transport, implement [`Endpoint` and `TransportStream`](../../../crates/nekolattice-network/src/transport.rs); policy, storage and history remain in the service and storage layers.
