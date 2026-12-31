# Device missing, or connection failing?

[简体中文](DISCOVERY_AND_TRANSPORT.md) · [Transfer guide](../../guides/transfer.en.md) · [Wire protocol](../PROTOCOL.md)

Turn on receiving on the target computer, copy its receive code, and test sending with that code first. If the file arrives, connectivity works and the issue is discovery. If the code fails too, inspect the address and port inside the code.

## Where nearby devices come from

[Desktop discovery](../../../apps/desktop/src-tauri/src/discovery.rs) browses `_nekodrop._tcp.local.`. A host advertises itself only while both receiving and nearby visibility are turned on. Turning visibility off does not stop receiving—anyone who already knows a reachable address can still send until you turn receiving off.

- `advertise_key` controls registration; the broadcast loop rechecks every 2 seconds on renames, port changes or receive toggles.
- `add_or_update_device` reads `device_id`, `device_name`, `platform`, `public_key` and `fingerprint` from TXT records. `first_ip_addr` picks the first IPv4 address, which on machines with VPNs or virtual adapters may be unreachable from peers.
- Nearby entries expire after 10 minutes without refresh and are never trusted automatically.
- `refresh_trusted_device_endpoint` updates only matched paired devices (immediately on endpoint/name/platform changes, otherwise throttled to at least 30 seconds).

Discovery relies on LAN multicast: guest Wi-Fi may block client-to-client traffic entirely or only multicast. Testing with a receive code separates the two quickly.

## Inside a receive code

Minimal TCP example (using a documentation-only address):

```text
nekodrop-v1;transport=tcp;host=192.0.2.12;port=45821
```

[`ConnectionTicket`](../../../crates/nekolattice-network/src/connection_ticket.rs) splits semicolon-separated fields and percent-decodes UTF-8 values (`name=My%20Mac` → `My Mac`). The legacy prefix `nekodrop-v1` is preserved for compatibility.

| Transport | Address fields | What to check |
| --- | --- | --- |
| `tcp` | `host`, `port` | Is the receiver listening on that port? Can the peer reach that NIC? |
| `iroh` | `node`, optional `addrs`, `relay` | Do both versions, direct addresses and network/NAT policies allow QUIC? |

Anyone can craft a code claiming any display name—always compare short codes on both screens when pairing.

## Direct vs relay

Cross-network receiving is off by default. [iroh transport](../../../crates/nekolattice-network/src/iroh_transport.rs) uses ALPN `nekodrop/1` with a 30-second connect timeout. Direct endpoints disable relays in v0.2.x (v0.1.1 senders may still contact n0); on Windows, the first direct bind runs a one-time `127.0.0.1` loopback check via [windows_gso.rs](../../../crates/nekolattice-network/src/iroh_transport/windows_gso.rs) and disables UDP segmentation offload (GSO) only if loss, error or timeout occurs. Public n0 relays forward ciphertext only while seeing IP addresses and connection times. Strip receive codes, public keys, fingerprints, device names and real IPs before sharing logs.

Remote workspace uses its own LAN TCP port (`45822`); cross-network receive codes cannot open shared folders ([remote workspace guide](../REMOTE_WORKSPACE.en.md)).

## Related tests

```sh
cargo test -p nekolattice-network connection_ticket
cargo test -p nekolattice-network iroh
```
