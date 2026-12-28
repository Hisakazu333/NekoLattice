# NekoLattice wire protocol

The desktop app and the sidecar share a file-transfer protocol. The wire name is `nekolink` and the envelope version is `1`. The [project rename](BRAND_MIGRATION.md) did not change either value.

This reference follows one file, `abc.txt`, containing exactly three ASCII bytes (`abc`, no newline). The offer, decision, file header and receipt below all describe that file. Session examples use placeholders for keys, signatures and hashes. For working handshakes, use the [session tests](../../crates/nekolattice-service/src/tests/authenticated_session.rs).

## Connecting

A receiver advertises `_nekodrop._tcp.local.` over mDNS when discovery is enabled. Its TXT fields include `device_id`, `device_name`, `platform`, `public_key` and `fingerprint`. The service record supplies the port. A discovery entry alone grants no access.

A sender can also use a connection ticket. A minimal ticket for a TCP listener looks like this.

```text
nekodrop-v1;transport=tcp;host=192.0.2.12;port=45821
```

An iroh ticket uses `transport=iroh` and `node`, with optional `addrs` and `relay`. Values are percent-encoded. Both forms may carry identity hints. See [ticket encoding](../../crates/nekolattice-network/src/connection_ticket.rs) and [discovery and transport](modules/DISCOVERY_AND_TRANSPORT.md). The iroh endpoint uses ALPN `nekodrop/1`. Public n0 relays forward ciphertext and can observe IP addresses and connection times.

## Framing

All length prefixes and counts below are unsigned 32-bit integers in network byte order. A length counts the following bytes, excluding the prefix itself. JSON is UTF-8.

| Field | Accepted by the reader |
| --- | --- |
| Control JSON length | 1 to 8,388,608 bytes |
| File count | At most 10,000, matching the accepted offer |
| File header JSON length | 1 to 65,536 bytes |
| Encrypted block header JSON length | 1 to 65,536 bytes |
| Plaintext per encrypted block | At most 65,536 bytes |
| Encrypted block ciphertext length | 1 to 65,568 bytes at the frame reader, with further checks when opened |

The [frame codec](../../crates/nekolattice-network/src/tcp_file/codec.rs) reads the exact number of bytes specified. [Encrypted blocks](../../crates/nekolattice-network/src/tcp_file/encrypted_receive.rs) have their own header and length checks. One socket read can contain part of a frame or several frames.

## Envelope

Each control frame carries an [`Envelope<T>`](../../crates/nekolattice-protocol/src/envelope.rs). The initial reader recognizes `device.hello`, `pairing.request`, `session.hello` and the legacy `file.offer`. A peer must also check that the kind is valid at this point in the exchange.

Here is the full `file.offer` envelope on the **legacy plaintext** path. In an encrypted session, the same offer payload goes inside `session.control`.

```json
{
  "protocol": "nekolink",
  "version": 1,
  "session_id": "transfer-1",
  "message_id": "transfer-1:offer",
  "kind": "file.offer",
  "sent_at_ms": 1781010000001,
  "capabilities": ["file_transfer", "file_sha256"],
  "payload": {
    "transfer_id": "transfer-1",
    "root_name": "abc.txt",
    "file_count": 1,
    "total_bytes": 3,
    "files": [
      {
        "manifest_path": "abc.txt",
        "size": 3,
        "sha256": "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
      }
    ]
  }
}
```

`file_count` must match the length of `files`. `total_bytes` is the sum of full file sizes, including bytes already present on the receiver. An offer may include `sender_device_id`, `sender_device_name` and `sender_public_key_fingerprint`. The sender ID and fingerprint must occur together. The receiver checks the authenticated session separately before applying any trust policy.

## Device identity

The `device.hello` payload contains a device identity, application name and version.

```json
{
  "identity": {
    "device_id": "neko-device-0f4a11c8b9a2d311",
    "device_name": "Studio Mac",
    "device_kind": "desktop",
    "platform": "macos",
    "public_key_fingerprint": "sha256:<64 hex digits>",
    "capabilities": ["file_transfer", "device_pairing"]
  },
  "app_name": "NekoLattice",
  "app_version": "0.1.0"
}
```

[Identity types](../../crates/nekolattice-protocol/src/identity.rs) use the following spellings.

- `device_kind` accepts `desktop`, `phone`, `tablet`, `openharmony`, `web`, `nas`, `agent_node` and `unknown`.
- `platform` accepts `macos`, `windows`, `linux`, `ios`, `android`, `openharmony`, `web` and `unknown`.
- `capabilities` describes protocol features. A capability is neither a local permission nor a guarantee that an application implements every operation associated with it.

## Pairing messages

The `pairing.request` payload below omits the outer envelope for readability. The public key and fingerprint must match. The desktop app shows the short code on both computers for the users to compare.

```json
{
  "request_id": "pairing-1780000000000",
  "device_id": "sender-device-id",
  "device_name": "Studio Mac",
  "platform": "macos",
  "public_key": "base64url-ed25519-public-key",
  "public_key_fingerprint": "sha256:hex",
  "pairing_code": "A1B-2C3",
  "listen_port": 45821
}
```

| Envelope kind | Payload |
| --- | --- |
| `pairing.accept` | `{"accepted":true,"reason":null}` |
| `pairing.reject` | `{"accepted":false,"reason":"declined"}` |

The reader rejects a decision whose `accepted` flag contradicts its kind. After confirmation, each desktop stores the peer’s ID, public key, fingerprint, name, endpoint and pairing information in [its trusted device records](../../apps/desktop/src-tauri/src/trusted_devices.rs). A one-time transfer does not create a pairing.

## Authenticated sessions

```text
initiator                              responder
session.hello   -------------------->
                <--------------------  session.ready
session.identity ------------------->
                <--------------------  session.identity
session.control (file.offer) ------->
                <--------------------  session.control (file.accept or file.decline)
file count, headers and blocks ----->  only if accepted
                <--------------------  session.control (transfer.complete)
```

### session.hello

```json
{
  "session_id": "session-1781010000000",
  "identity": {
    "device_id": "sender-device-id",
    "device_name": "Studio Mac",
    "device_kind": "desktop",
    "platform": "macos",
    "public_key_fingerprint": "sha256:hex",
    "capabilities": ["file_transfer", "device_pairing", "encrypted_session"]
  },
  "key_agreement": "x25519",
  "ephemeral_public_key": "base64-public-key",
  "supported_ciphers": ["xchacha20poly1305", "aes256gcm"]
}
```

### session.ready

```json
{
  "session_id": "session-1781010000000",
  "identity": {
    "device_id": "receiver-device-id",
    "device_name": "Peer Windows",
    "device_kind": "desktop",
    "platform": "windows",
    "public_key_fingerprint": "sha256:peer",
    "capabilities": ["file_transfer", "device_pairing", "encrypted_session"]
  },
  "key_agreement": "x25519",
  "ephemeral_public_key": "base64-peer-public-key",
  "cipher": "xchacha20poly1305",
  "handshake_hash": "sha256:hex"
}
```

The responder picks a supported cipher from the offer. The default preference is `xchacha20poly1305` followed by `aes256gcm`. Both parties verify the session ID, selected algorithms and transcript hash. See [negotiation](../../crates/nekolattice-protocol/src/session_handshake.rs) and [transcript encoding](../../crates/nekolattice-protocol/src/session_transcript.rs).

### Session keys and identity

[Key derivation](../../crates/nekolattice-protocol/src/session_keys.rs) uses the verified handshake. The sender’s `send` context is the receiver’s `receive` context.

```text
key agreement: x25519
ephemeral public key encoding: base64url without padding, 32 decoded bytes
shared secret length: 32 bytes
traffic key length: 32 bytes
KDF: HKDF-SHA256
salt: handshake_hash decoded from sha256:<64 hex chars>
send info: nekolink/<session_id>/<key_agreement>/<cipher>/<local_device_id>-><peer_device_id>
receive info: nekolink/<session_id>/<key_agreement>/<cipher>/<peer_device_id>-><local_device_id>
```

In `session.identity` each side sends a [signed binding](../../crates/nekolattice-protocol/src/session_identity.rs). The binding includes `role`, `session_id`, `device_id`, `public_key_fingerprint`, `session_ephemeral_public_key` and `handshake_hash`. The Ed25519 signature covers the canonical binding hash. Serializing a JSON object in an arbitrary field order will not reproduce that input.

The public key and signature use unpadded base64url. The desktop checks the binding against the handshake and, for paired devices, the saved public key. An authenticated but unpaired sender still needs the recipient’s approval. The [security model](SECURITY.md) describes the unsigned and legacy cases.

### session.control

The outer envelope kind is `session.control`. Its [payload](../../crates/nekolattice-protocol/src/session_payload.rs) carries `inner_kind`, `header` and `ciphertext`. The traffic header holds `cipher`, `kind`, `direction`, `counter` and `nonce`. Nonces and control ciphertext are JSON byte arrays. The associated data includes the protocol, version, session ID, message ID, outer kind and inner kind.

Control and file frames use [traffic counters](../../crates/nekolattice-protocol/src/session_traffic.rs). The two local directions have independent counters starting at zero. The nonce ends with the big-endian 64-bit counter and has a zero prefix. The negotiated cipher determines the length, 24 bytes for XChaCha20-Poly1305 or 12 bytes for AES-256-GCM. Both use 32-byte traffic keys. The default control replay window covers 64 counters. Readers reject duplicates and counters below the window.

## Transfer messages

### Accept or decline

If the receiver has the first two bytes of `abc.txt`, the `file.accept` payload can say so.

```json
{
  "accepted": true,
  "reason": null,
  "resume_files": [
    { "manifest_path": "abc.txt", "received_bytes": 2 }
  ]
}
```

An ordinary acceptance omits `resume_files`. A `file.decline` carries `accepted: false` and an optional reason. A decline cannot include resume entries. The sender waits for a decision before writing the file count. The TCP decision timeout is 330 seconds and the normal I/O stall timeout is 60 seconds. See [transport.rs](../../crates/nekolattice-network/src/transport.rs).

### File data

```text
u32 file_count
repeat file_count times:
    u32 file_header_length
    UTF-8 JSON FileFrameHeader
    data for bytes [offset, size)
```

For the resumed transfer above, the single file header is

```json
{
  "manifest_path": "abc.txt",
  "size": 3,
  "sha256": "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
  "offset": 2
}
```

The sender now transmits just `c`. The header still contains the full length and SHA-256 of `abc`. Missing `offset` means zero.

- In an encrypted session, each block starts with a length-prefixed JSON `EncryptedFileFrameHeader` followed by a length-prefixed binary ciphertext. Associated data binds `transfer_id`, `manifest_path`, `offset`, `plain_size` and the traffic header. The receiver opens blocks as storage requests bytes. The outer file header, including the path, is visible on a plain TCP stream even with application-level payload encryption.
- On the legacy path the file data is exactly `size - offset` raw bytes. Desktop receivers require manual approval and reject plaintext claims to a paired identity. This path cannot establish trust or silently import a bundle.

### Completion

After writing and verifying an encrypted transfer, the receiver returns a `transfer.complete` payload.

```json
{
  "transfer_id": "transfer-1",
  "verified": true,
  "file_count": 1,
  "total_bytes": 3
}
```

The [sender](../../crates/nekolattice-service/src/session.rs) checks that the transfer ID matches and `verified` is true. A failure can include `error`. A socket close before this receipt leaves delivery unconfirmed. The legacy plaintext writer has no equivalent receipt.

## Resume model

The receiver checks completed files and `.nekodrop-part` files against the incoming manifest. For each usable prefix it returns a positive `received_bytes` in the decision. The [sender](../../crates/nekolattice-network/src/tcp_file/resume.rs) rejects duplicate resume paths and offsets beyond the source file. The receiver checks each header against the offer and accepted offset, then verifies the entire file before publishing it.

`manifest_path` is relative and uses forward slashes. Empty segments, `.`, `..`, backslashes, leading or trailing whitespace, Windows reserved names and unsafe characters are rejected. See [validation](../../crates/nekolattice-protocol/src/transfer.rs) for the exact rules.

## Remote workspace

The authenticated LAN workspace uses [its own request and response types](../../crates/nekolattice-protocol/src/workspace.rs). Its host chooses the root. An old-style `get_workspace` is allowed for discovery only. Other legacy operations are rejected. A v2 request to ask for read access looks like this inside the session.

```json
{
  "op": "workspace_v2",
  "grant_id": null,
  "request": { "op": "request_access", "level": "read", "reason": "Review the draft" }
}
```

Responses use `kind`. A pending receipt contains `request_id` and `expires_at_ms`. A grant binds `grant_id` to `level` (`read`, `read_write` or `read_write_delete`), an optional expiry, terminal permission and a visible root label. The optional `lifetime` (`session`, `hour` or `standing`) and `server_time_ms` are absent on older v2 hosts. A missing expiry by itself does not imply permanent access.

For a workspace copy, `workspace_opened.copy_resume` defaults to false. A capable host accepts `inspect_upload` for the owner’s staging path and replies with `upload_state`. Its `checkpoint.state` is one of the following.

| State | Additional fields | Meaning |
| --- | --- | --- |
| `missing` | None | No matching upload was found. |
| `staging` | `written`, `sha256` | The host has a prefix. `null` means the staging directory exists but no file was written. Zero means an empty file. |
| `published` | `destination`, `sha256` | The final file may already be in place even if the sender missed the acknowledgment. |

`read_file` allows at most 256 KiB per request. `write_file` takes at most 1 MiB and must continue at the recorded offset. Workspace copies have separate [recovery rules](REMOTE_WORKSPACE.md) and [tests](../../crates/nekolattice-service/src/workspace/copy/tests/resume.rs). They do not send `file.accept.resume_files`.

## Bundles and other names

A [bundle](BUNDLE_SPEC.md) travels as ordinary files. There is no `bundle.offer`. The recipient stages eligible packages for review. [Local Bridge](ADAPTER_SPEC.md) uses a separate local request protocol for inspection, import and rollback.

The `MessageKind` enum also defines `device.heartbeat`, `file.header`, `file.complete`, `error`, `agent.command`, `agent.result`, `companion.state` and `state.sync`. A name in that enum does not establish a working application feature. In particular, the file headers above are length-prefixed JSON, not separate `file.header` envelopes.

## Errors and versioning

The [protocol error enum](../../crates/nekolattice-protocol/src/errors.rs) uses snake case. The application may translate an error locally. A protocol error does not guarantee that a peer received an error frame.

| Category | Codes |
| --- | --- |
| Format | `unsupported_protocol`, `unsupported_version`, `invalid_envelope`, `unexpected_message_kind`, `invalid_payload` |
| Access | `device_not_trusted`, `pairing_required`, `user_declined`, `permission_denied` |
| Files | `disk_full`, `file_changed`, `checksum_failed` |
| Session | `timeout`, `network_interrupted`, `transfer_cancelled`, `internal_error` |

Changing the wire contract requires a compatibility plan and tests with existing messages. Earlier sketches of `SEND_OFFER`, `CHUNK` and `CANCEL` are in the [original proposal](https://github.com/Hisakazu333/NekoLattice/blob/ece07ab0808c8d14ce41bd857782b0664fe29da3/docs/dev/PROTOCOL.md#target-trusted-device-messages). They are not v1 frames.

[Protocol tests](../../crates/nekolattice-protocol/src/tests/) · [Network tests](../../crates/nekolattice-network/src/tcp_file/tests/) · [Service tests](../../crates/nekolattice-service/src/tests/)
