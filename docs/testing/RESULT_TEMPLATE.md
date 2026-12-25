# Desktop transfer results

Copy this file to `docs/testing/results/YYYY-MM-DD-commit-tester.md`. Use the [test matrix](LARGE_FILE_TRANSFER_MATRIX.md) for directions, file sizes and release criteria. Record the exact artifact for each run. Replace personal identifiers and private paths with consistent labels before sharing.

## Build

| Field | Value |
| --- | --- |
| Date and time zone | |
| Tester | |
| Branch, tag or release candidate | |
| Full commit ID | |
| Clean install or upgrade from version | |
| macOS DMG filename and SHA-256 | |
| Windows NSIS filename and SHA-256 | |
| Windows MSI filename and SHA-256 | |

## Machines

| Field | Mac | Windows 11 PC |
| --- | --- | --- |
| Device label | | |
| OS version and CPU architecture | | |
| App version and installer used | | |
| Local address or redacted subnet label | | |
| Receive directory and free space | | |
| Firewall and local network permissions | | |
| VPN, proxy or virtual adapters | | |

## Network

| Field | Value |
| --- | --- |
| Wi-Fi, Ethernet, hotspot or guest network | |
| Router or hotspot model | |
| Same subnet | |
| mDNS discovery available | |
| Changes between cases | |

## Cases

Use `PASS` for a verified outcome, `FAIL` for an unexpected outcome, `BLOCKED` for a missing prerequisite and `SKIPPED` for a deliberate omission. Explain all non-passing results. Link the source and destination checksums or the corresponding manifest comparison. Record the case-specific installer when switching between NSIS and MSI.

| Case | Result | Duration | MiB/s | Evidence or issue |
| --- | --- | --- | --- | --- |
| `P0-001` | | | | |
| `P0-002` | | | | |
| `P0-003` | | | | |
| `P0-004` | | | | |
| `P0-005` | | | | |
| `P0-006` | | | | |
| `P1-001` | | | | |
| `P1-002` | | | | |
| `P1-003` | | | | |
| `P1-004` | | | | |
| `P1-005` | | | | |
| `P1-006` | | | | |
| `P1-007` | | | | |
| `P1-008` | | | | |
| `P1-009` | | | | |
| `P1-010` | | | | |
| `P1-011` | | | | |
| `P1-012` | | | | |
| `P2-001` | | | | |
| `P2-002` | | | | |
| `P2-003` | | | | |
| `P2-004` | | | | |
| `P2-005` | | | | |
| `P2-006` | | | | |
| `P2-007` | | | | |
| `P2-008` | | | | |

## Failure or blocker

Copy this section for each affected case.

- **Case and direction**
- **Input and steps**
- **Expected behavior**
- **Observed behavior on each machine**
- **Last confirmed offset and files left on disk**
- **Redacted log or screenshot**
- **Issue or pull request**
- **Recovery or workaround**

## Release decision

| Candidate | Pass or blocked | Evidence and unresolved cases |
| --- | --- | --- |
| Internal test build | | |
| Public beta | | |
