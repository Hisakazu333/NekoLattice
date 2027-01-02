# Send a file between two computers

[简体中文](transfer.md) · [Downloads](https://github.com/Hisakazu333/NekoLattice/releases) · [Project home](../../README.md)

Run the app on both computers. The steps below follow **NekoLattice v0.2.x**; differences for legacy NekoDrop v0.1.1 are noted inline.

## Verify the installer

Download the installer and `SHA256SUMS.txt` from the same release on [GitHub Releases](https://github.com/Hisakazu333/NekoLattice/releases) (adjust the version number below if needed). Open a terminal in your downloads folder and run the command for your computer.

**Mac with Apple silicon**

```sh
shasum -a 256 NekoLattice_0.2.1_aarch64.dmg
```

**Intel Mac**

```sh
shasum -a 256 NekoLattice_0.2.1_x64.dmg
```

**Windows PowerShell**

```powershell
Get-FileHash .\NekoLattice_0.2.1_x64-setup.exe -Algorithm SHA256
```

Find the same filename in the checksum list. The 64 hexadecimal characters must match, ignoring case. A checksum confirms that the file matches the list. Current installers are unsigned. Stop if the source is unfamiliar, the hashes differ or your system reports malware. See the [security notice](https://github.com/Hisakazu333/NekoLattice/issues/270).

## Send a PDF from a Mac to a Windows PC

Join the same local network and allow the app to access it. On Windows, turn on receiving and check the destination folder and available space. You can send a file by receive code without pairing (legacy v0.1.1 calls this a *connection code*).

| Action | NekoLattice v0.2.x | Legacy NekoDrop v0.1.1 |
| --- | --- | --- |
| Copy on Windows | Pair a new device → Receive code → My receive code → LAN | Settings (设置) → LAN connection code (局域网连接码) |
| Paste on the Mac | Pair a new device → Receive code | Send by code (通过连接码发送) |

Share the Windows code privately with the Mac and paste it into the app.

- In **NekoLattice v0.2.x**, click **Choose files…** and select the PDF. Back in **New transfer**, check the receive code and attachment, then click **Send**. If a transfer is already running, click **Queue**.
- In **legacy v0.1.1**, select the PDF and hover over Send. Proceed only if the tooltip says **通过连接码发送**. [A selected device takes priority over the code](https://github.com/Hisakazu333/NekoLattice/blob/638aba7a5676418f1da47d683103e0f2a40dc816/apps/desktop/src/context/AppContext.tsx). Stop if the tooltip names another computer or says the file will be queued.

On Windows, check the sender, filename and size. Click **接收** (accept) and wait for verification. If you organize files by sender, look in the subfolder named after the Mac.

Copy a fresh code after changing networks or ports, or restarting the receiver. On a LAN you can also enter the receiver's `IP:port`. Replace the example address in `192.0.2.12:45821` with the actual one. Keep codes out of public issues.

## Send a note with your files

Press `⌘N` or `Ctrl+N` to open **New transfer**. Select an online paired device or switch to **Receive code**. Type a note and add files or folders. You can also send the note on its own. It arrives as a UTF-8 text file.

- Pasting text on the home page or an online device page opens a draft. Press `Esc` to minimize it and click **Draft** in the toolbar to return. **Cancel** discards the current draft. Save any text you want to keep before quitting the app.
- Drop files into the draft to add them. Dropping files directly on an online device in the sidebar or its drop target sends them immediately.
- Each bundle travels separately so the receiver can import it. If you cancel a batch or a send fails, reopen the draft to retry the remaining items.

Open **Receive panel** in the toolbar with `⌘\` or `Ctrl+\` to review incoming files, copy a receive code or set a speed limit. To find an earlier file, filter **History** by incoming transfers and open the menu next to the file. Check the path before opening it.

## Pair computers you use regularly

Once paired, drop a file on the other computer’s name in the sidebar to send it. Pairing saves the device identity. Automatic acceptance and folder sharing each require separate permission.

- In **NekoLattice v0.2.x**, open **Pair a new device**, select the nearby computer and click **Pair**. Accept only if the codes on both screens match.
- In **legacy v0.1.1**, open Devices (设备) and click Pair (配对). The sender may show the code only after pairing. If you can’t compare both codes before accepting or if they differ, decline and send by connection code instead.

If the device doesn't appear, check that receiving is on at both ends. Guest Wi-Fi often isolates devices. If only discovery fails, try sending by code.

## Send across networks

On the receiver, turn on cross-network receiving in Settings. Try a direct connection first. If it fails, decide whether to allow a relay. Copy the cross-network code from **My receive code** (or Settings in legacy v0.1.1). Send it privately and paste it on the sender as above.

The [v0.1.1 sender](https://github.com/Hisakazu333/NekoLattice/blob/638aba7a5676418f1da47d683103e0f2a40dc816/crates/nekodrop-network/src/iroh_transport.rs) may contact n0 even when the receiver selects direct mode. Public relays forward ciphertext and can see IP addresses and connection times. To keep transfers on your local network, use the LAN code.

The [remote workspace](../dev/REMOTE_WORKSPACE.md) only works on the LAN. Keep its port off the public internet.

## If a transfer stops

| Symptom | What to try |
| --- | --- |
| Waiting for the receiver | Look for a pending request on the receiving computer and check its receive policy. |
| Out of space | Free space on the receiver or choose another destination and retry. |
| Lost connection | Reconnect. Keep the source file and the receiver’s partial file intact. When you retry the same file, the app checks whether it can resume. |
| WSL reports `failed to finalize` on a Windows drive | Some mounts cannot safely rename a file without overwriting an existing one. Keep the original and the `.nekodrop-part` file. Retry in a new folder on the Linux filesystem or use the Windows receiver for that drive. |
| Verification failed | Check that the source did not change during the transfer, then resend it. |
| You need to stop just one transfer | Cancel that task. Turning off receiving affects subsequent requests. |

If the problem persists, [open an issue](https://github.com/Hisakazu333/NekoLattice/issues/new/choose) with the app version and OS on both computers, network type and the step that failed. Redact paths, filenames, addresses and codes.
