# NekoLattice

[English](README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [Русский](README.ru.md) · [Español](README.es.md) · [Português (Brasil)](README.pt-BR.md)

在 Mac 和 Windows 電腦之間傳送檔案、資料夾和文字。兩台電腦連上同一個區域網路就能直接傳送，不必註冊帳號或上傳到雲端硬碟。

[下載](https://github.com/Hisakazu333/NekoLattice/releases) · [使用說明（簡體中文）](docs/guides/transfer.md) · [參與開發](CONTRIBUTING.zh-CN.md)

## 安裝

請在兩台電腦上安裝 [v0.1.1](https://github.com/Hisakazu333/NekoLattice/releases/tag/v0.1.1)。這個版本仍叫 **NekoDrop**，介面使用簡體中文。

| 電腦 | 安裝檔 |
| --- | --- |
| Mac，Apple 晶片 | `NekoDrop_0.1.1_aarch64.dmg` |
| Mac，Intel 處理器 | `NekoDrop_0.1.1_x64.dmg` |
| Windows 10 / 11，x64 | `NekoDrop_0.1.1_x64-setup.exe` |

> [!CAUTION]
> 只從本專案的 [GitHub Releases](https://github.com/Hisakazu333/NekoLattice/releases) 下載。v0.1.1 安裝檔未簽署，請先核對同一版本的 `SHA256SUMS.txt`。
> `neko-drop[.]com` 是仿冒網站。請勿執行該站提供的程式，也不要略過系統警告。詳見 [#270](https://github.com/Hisakazu333/NekoLattice/issues/270)。

NekoDrop v0.1.1 不會自動檢查更新。改用 NekoLattice 前，請先閱讀 [v0.2.0 升級說明](docs/release-notes/v0.2.0.md#从-nekodrop-升级)。

## 第一次傳檔

1. 兩台電腦連上同一個區域網路。在接收端開啟收件，從設定複製區域網路連線碼（「局域网连接码」），私下傳給對方。
2. 在傳送端選「通过连接码发送」，貼上連線碼，再選檔案。v0.1.1 會優先使用已選的裝置。將滑鼠停在傳送按鈕上，確認提示為「通过连接码发送」再按。
3. 在接收端確認傳送者、檔名和大小，按「接收」。傳完後，請到設定中的接收資料夾查看檔案。

連線碼不會讓兩台電腦自動配對。若已配對，可以直接將檔案拖到側邊欄的裝置名稱上。

跨網傳送時，接收端需先開啟跨網收件，改用跨網連線碼。即使接收端選擇直連，v0.1.1 傳送端仍可能連上 n0。公共中繼只轉送密文，但能看見 IP 位址及連線時間。

## 開發版

![在 Work Mac 選取 Studio PC，準備傳送檔案](docs/assets/desktop/zh-TW.png)

畫面使用範例裝置。Studio PC 另外授權了 `Design` 資料夾。一般傳檔無須開啟共享。

[遠端工作區](docs/dev/REMOTE_WORKSPACE.md) 是區域網路內的實驗功能。共享端選擇資料夾後逐一授權裝置，預設唯讀，結束應用程式即失效。隔離終端機需另行同意。

安裝 Rust 穩定版、Node.js 22 LTS 和 [Tauri 2 所需的系統元件](https://v2.tauri.app/start/prerequisites/) 後，在專案根目錄執行

```sh
npm ci
npm run tauri dev
```

[回報問題](https://github.com/Hisakazu333/NekoLattice/issues/new/choose)時請附系統、版本及重現步驟。安全漏洞請[私下回報](SECURITY.md)。提交 PR 請以 `develop` 為目標分支。

[文件索引](docs/README.md) · [功能現況](docs/product/STATUS.md) · [Apache-2.0](LICENSE) · [第三方授權](THIRD_PARTY_NOTICES.md)
