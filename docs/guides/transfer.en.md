# Send a file between two computers

[简体中文](transfer.md) · [Downloads](https://github.com/Hisakazu333/NekoLattice/releases) · [Project home](../../README.md)

Run the app on both computers. The published NekoDrop v0.1.1 and the NekoLattice development build use different names for some controls.

## Verify the installer

Download the installer and `SHA256SUMS.txt` from the [same release](https://github.com/Hisakazu333/NekoLattice/releases/tag/v0.1.1). Open a terminal in your downloads folder and run the command for your computer.

**Mac with Apple silicon**

```sh
shasum -a 256 NekoDrop_0.1.1_aarch64.dmg
```

**Intel Mac**

```sh
shasum -a 256 NekoDrop_0.1.1_x64.dmg
```

**Windows PowerShell**

```powershell
Get-FileHash .\NekoDrop_0.1.1_x64-setup.exe -Algorithm SHA256
```

Find the same filename in the checksum list. The 64 hexadecimal characters must match, ignoring case. A checksum confirms that the file matches the list. The v0.1.1 installers are unsigned. Stop if the source is unfamiliar, the hashes differ or your system reports malware. See the [security notice](https://github.com/Hisakazu333/NekoLattice/issues/270).

## Send a PDF from a Mac to a Windows PC

1. On Windows, enable receiving and check the destination folder and free space. Open the app on the Mac and allow local network access.
2. Select the PC on the Mac. For a computer you use regularly, request pairing. Confirm only if both screens show the same code.
3. Drop the PDF on the PC’s name. When a request appears on Windows, check the sender, filename and size before accepting.
4. Wait for verification, then open the destination folder. If you organize files by sender, look in the subfolder named after the Mac.

Pairing lets the app recognize a device on its next connection. Automatic acceptance requires a separate setting on the receiver. Pairing never shares a folder.

## If the other computer doesn't appear

Check that the computers can reach each other. Guest Wi-Fi often isolates devices. If only discovery fails, try a one-time transfer by code.

| Action | NekoDrop v0.1.1 | NekoLattice development build |
| --- | --- | --- |
| Copy on the receiver | Settings → LAN connection code (局域网连接码) | Pair a new device → Receive code → My receive code → LAN |
| Paste on the sender | Send via connection code (通过连接码发送) | Pair a new device → Receive code |

Copy a fresh code after changing networks, changing the port or restarting the receiver. On a LAN you can also enter the receiver’s `IP:port`, replacing the example `192.0.2.12:45821` with the real address. Keep codes out of public issues.

## Send across networks

On the receiver, turn on cross-network receiving in Settings. Try a direct connection first. If it fails, decide whether to allow a relay. Copy the cross-network code from Settings in v0.1.1 or **My receive code** in the development build. Send it privately and paste it on the sender as above.

Public n0 relays forward ciphertext and can see IP addresses and connection times. The [remote workspace](../dev/REMOTE_WORKSPACE.md) only works on the LAN. Keep its port off the public internet.

## If a transfer stops

| Symptom | What to try |
| --- | --- |
| Waiting for the receiver | Look for a pending request on the receiving computer and check its receive policy. |
| Out of space | Free space on the receiver or choose another destination and retry. |
| Lost connection | Reconnect. Keep the source file and the receiver’s partial file intact. When you retry the same file, the app checks whether it can resume. |
| Verification failed | Check that the source did not change during the transfer, then resend it. |
| You need to stop just one transfer | Cancel that task. Turning off receiving affects subsequent requests. |

If the problem persists, [open an issue](https://github.com/Hisakazu333/NekoLattice/issues/new/choose) with the app version and OS on both computers, network type and the step that failed. Redact paths, filenames, addresses and codes.
