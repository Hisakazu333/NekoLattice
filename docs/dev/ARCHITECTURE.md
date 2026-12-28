# How a transfer works

When you drop a folder on a paired device, the sender builds a manifest and asks the receiver to accept it. On the default encrypted path, the sender reports success only after the receiver confirms that it verified the files.

## From a drop to an offer

1. The [React desktop](../../apps/desktop/src/) resolves the drop target and asks the Tauri host to send the selected paths. The file contents stay outside the webview.
2. The [target resolver](../../apps/desktop/src-tauri/src/commands/transfer_targets.rs) looks up the trusted record. An address from discovery tells the host where to connect. The authenticated peer must match the saved identity. A one-time code takes a separate path and does not create trust.
3. The [service](../../crates/nekolattice-service/src/transfer_plan.rs) asks [storage](../../crates/nekolattice-storage/src/manifest_builder.rs) to enumerate the sources and hash them. The plan pairs local source paths with relative manifest paths. Only the manifest paths go on the wire.
4. The [network crate](../../crates/nekolattice-network/src/) opens a TCP or iroh stream. Both peers negotiate a session. The sender offers the manifest and waits for a decision before sending any file contents.

```mermaid
sequenceDiagram
    participant S as Sending desktop
    participant R as Receiving desktop
    participant D as Receiver storage
    S->>R: Session and identity exchange
    S->>R: Offer with relative paths, sizes and hashes
    R->>D: Check partial files and free space
    D-->>R: Existing bytes and available space
    alt Receiver accepts
        R-->>S: Accept with resume offsets
        S->>R: Remaining file data
        R->>D: Write, verify and publish
        D-->>R: Verified files or error
        R-->>S: transfer.complete with verification result
    else Receiver declines
        R-->>S: Decline
    end
```

## What the receiver trusts

The [desktop receive handler](../../apps/desktop/src-tauri/src/commands/receive_connection.rs) supplies identity checks, receive policy and user decisions to the service. A request to accept a file is tied to one pending offer. A late response cannot approve the next sender.

A signed identity and a trusted device are distinct. The signature authenticates the peer’s key. Pairing records which key the user chose to trust. Automatic acceptance requires both checks and the receiver’s explicit policy.

The compatibility reader can still handle an older plaintext offer. It requires manual approval and rejects attempts to use an already paired device ID. It does not refresh trusted-device records or stage a bundle. See [security](SECURITY.md) and the [wire reference](PROTOCOL.md).

## Interrupted transfers

The receiver checks existing files and `.nekodrop-part` data before deciding how much space it needs. The sender uses the returned offsets and reports progress from that point. Storage checks the final digest before publishing a file. Cancelling a receive stops that transfer and leaves the listener available.

An ordinary queued send can survive a restart. A [workspace copy](../../crates/nekolattice-service/src/workspace/copy.rs) keeps open handles, its grant and verification state in the initiating process. Both appear in **In progress**, but they have different recovery rules. A workspace upload never becomes an ordinary resend just because it appears in history.

## After a file arrives

Ordinary files stay in the receive directory. A matching [bundle](BUNDLE_SPEC.md) also goes through validation and a trust check before it can be staged. Import writes to the local import area and records a receipt. A failure to stage or import does not imply a failed network transfer.

A local application can use the [Local Bridge](ADAPTER_SPEC.md) to request a transfer or an import. The host checks scopes, queues the action and records the outcome. A queue acknowledgement means the request was accepted for processing. The caller checks the result separately.

## Where to work

[Module index](MODULES.md) lists code and tests by feature. [Development](DEVELOPMENT.md) includes a loopback exercise. The [desktop application](modules/NEKODROP.md), [discovery notes](modules/DISCOVERY_AND_TRANSPORT.md) and [Rust APIs](modules/NEKOLINK.md) cover their respective entry points.
