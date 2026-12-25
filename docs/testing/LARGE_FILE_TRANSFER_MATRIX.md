# Desktop file transfer tests

Use one Mac and one Windows 11 PC. Install the exact packages under test and run each direction separately. Start a new [result sheet](RESULT_TEMPLATE.md) for each build. [Workspace uploads and downloads](REMOTE_WORKSPACE.md) use a different protocol and have their own tests.

## Release criteria

| Build | Required evidence |
| --- | --- |
| Internal test build | All six P0 cases pass in the indicated directions. Record both installer paths and SHA-256 values. |
| Public beta | Use clean installations of a tagged build or release candidate. All P0 and P1 cases pass. Document other known failures and any workarounds. |

A checksum mismatch, a file in the wrong location or a failed transfer presented as complete blocks release. A workaround does not turn a required case into a pass. Never carry a pass forward to another installer.

Record the commit, OS versions, CPU architectures, network topology, firewall, VPN, virtual adapters, receive directories and free space. Keep machine names and IP addresses in the private test log. Use labels such as `Mac A` and `PC B` in public reports.

## Test files

Use a fresh directory for every run. Keep the source unchanged while a test is in progress. For folders, compare relative paths, file counts, sizes and SHA-256 for every file. Include at least one name with spaces, parentheses, `+`, `-`, `_` and `.` in the folder tests (`spaces-symbols`).

| Payload | Contents |
| --- | --- |
| `small-single` | One text file under 1 MB |
| `small-folder` | A nested tree with 10–30 files |
| `unicode-path` | A path such as `项目/设计稿/封面.png`, using the local system’s separators |
| `many-small` | About 2,000 small files across several levels |
| `large-1g`, `large-5g`, `large-10g` | One file of the specified size in GiB |

Run only the commands for the sizes you need. Creating all three takes 16 GiB on the source alone. Use an empty test directory and check free space first. For resume cases, also try a file with varying content so a misplaced block cannot hide among identical zero bytes.

**macOS**

```sh
mkfile 1g large-1g.bin
mkfile 5g large-5g.bin
mkfile 10g large-10g.bin
shasum -a 256 large-1g.bin
```

**Windows PowerShell**

```powershell
fsutil file createnew large-1g.bin 1073741824
fsutil file createnew large-5g.bin 5368709120
fsutil file createnew large-10g.bin 10737418240
Get-FileHash -Algorithm SHA256 -LiteralPath .\large-1g.bin
```

Use the hash command on both the source and the received file, changing the filename as needed. Windows may print uppercase hex.

## P0 · Installation and first transfer

Each row describes two runs. Record a result for each ID, even if the reverse direction is blocked.

| Mac → PC | PC → Mac | Method | What to verify |
| --- | --- | --- | --- |
| `P0-001` | `P0-002` | Open receiving, discover the peer, pair it and send `small-single`. | The receiver follows its approval policy. Both histories agree and the file opens from the expected location. |
| `P0-003` | `P0-004` | Send `small-folder` using the receiver’s current connection code. | Directory names and contents survive. Reveal the result from history. |
| `P0-005` | `P0-006` | Enter the reachable `IP:port` manually and send `small-single`. | The file arrives. Separately try an unavailable test endpoint and check that the sender reports a connection error without hanging. |

## P1 · Reliability

Use paired devices on the same LAN. For every successful transfer, compare the output with the original and check both histories.

| Mac → PC | PC → Mac | Test | What to verify |
| --- | --- | --- | --- |
| `P1-001` | `P1-002` | Select `unicode-path` in the native picker. | Compare the picker, offer, manifest, disk and history. No character becomes `�`. |
| `P1-003` | `P1-004` | Send `large-1g`. | Progress advances. Speed and ETA update as samples arrive. The final digest matches. |
| `P1-005` | `P1-006` | Send `large-5g`. | Both windows respond throughout scanning, transfer and verification. |
| `P1-007` | `P1-008` | Cancel `large-1g` partway through, then retry from the sender. | No incomplete file is presented as final. Record the retained prefix and resumed offset, or why a fresh transfer began. Check the final digest. |
| `P1-009` | `P1-010` | Send `many-small`. | Every relative path and file arrives once. Record scan and transfer times separately. |
| `P1-011` | `P1-012` | Select a disposable test volume with less space than the remaining bytes of `large-5g`. | The receiver declines or reports insufficient space before streaming the payload. No final file appears. Do not fill the system disk to run this case. |

## P2 · Network and stress tests

| ID | Direction | Test | What to verify |
| --- | --- | --- | --- |
| `P2-001` | Mac → PC | Send `large-10g` over Wi-Fi. | Record completion, throughput and digest, or the exact failure and recovery steps. |
| `P2-002` | PC → Mac | Repeat the 10 GiB run. | Compare both directions. |
| `P2-003` | Mac → PC | Send `large-1g` between Ethernet and Wi-Fi on the same router. | Try discovery first. Record the result of a connection code separately. |
| `P2-004` | PC → Mac | Reverse the mixed network run. | Record which interface each side used. |
| `P2-005` | Mac → PC | On an isolated guest network, try discovery and a code with `small-single`. | Record whether multicast or all peer traffic is blocked. A failed connection should leave the UI usable. |
| `P2-006` | Mac → PC | Send `small-single` to a Windows test host whose firewall blocks inbound traffic for the app. | The sender reports a timeout or reachability error. Restore the test host’s original policy afterwards. |
| `P2-007` | Mac → PC | Quit the receiving process during `large-1g`, reopen and retry. | The sender leaves the active state. The retry produces one verified file. |
| `P2-008` | PC → Mac | Repeat with the Mac as receiver. | Quitting the process matters here. Closing a window may leave the app running. |

## When a run fails

Write down the last successful step on each machine. A path that first changes in the picker suggests a different bug from one that changes during manifest creation. If the recipient never sees the offer, check discovery, pairing, the scan, size validation and free space. For a mid-transfer failure, record the last confirmed byte count, disconnect, cancellation and retry behavior. After verification, check publication, history and the reveal action separately.

Link a redacted log or screenshot to the case ID. Mark unavailable hardware or a missing installer as `BLOCKED`. Explain any `SKIPPED` case. The [June 2026 build record](results/2026-06-12-830e4d8-codex.md) shows how to report a package build when no second machine was available.
