# NekoLattice

[English](README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [Русский](README.ru.md) · [Español](README.es.md) · [Português (Brasil)](README.pt-BR.md)

在 Mac 和 Windows 電腦之間傳送檔案、資料夾和文字。兩台電腦連上同一個區域網路就能直接傳送，不必註冊帳號或上傳到雲端硬碟。

[下載](https://github.com/Hisakazu333/NekoLattice/releases) · [使用說明（簡體中文）](docs/guides/transfer.md) · [參與開發](CONTRIBUTING.zh-CN.md)

## 安裝

兩台電腦都要安裝。發行 [v0.1.1](https://github.com/Hisakazu333/NekoLattice/releases/tag/v0.1.1) 時，專案還叫 **NekoDrop**。

| 電腦 | 安裝檔 |
| --- | --- |
| Mac，Apple 晶片 | `NekoDrop_0.1.1_aarch64.dmg` |
| Mac，Intel 處理器 | `NekoDrop_0.1.1_x64.dmg` |
| Windows 10 / 11，x64 | `NekoDrop_0.1.1_x64-setup.exe` |

> [!CAUTION]
> 只從本專案的 [GitHub Releases](https://github.com/Hisakazu333/NekoLattice/releases) 下載。v0.1.1 安裝檔未簽署，請先核對同一版本的 `SHA256SUMS.txt`。
> `neko-drop[.]com` 是仿冒網站。請勿執行該站提供的程式，也不要略過系統警告。詳見 [#270](https://github.com/Hisakazu333/NekoLattice/issues/270)。

## 第一次傳檔

1. 在兩台電腦開啟應用程式並啟用收件。先確認接收端的儲存位置。
2. 選取另一台電腦並要求配對。兩邊顯示的配對碼相同才接受。
3. 把檔案拖到對方的裝置名稱上。接收端確認檔名和大小後即可接收。

若清單沒有顯示對方的電腦，可從接收端設定複製連線碼，貼到傳送端使用。這次傳送不會讓兩台電腦自動配對。

若兩端位於不同網路，請在接收端開啟跨網收件，私下提供跨網連線碼。使用 n0 公共中繼時，中繼只轉送密文，但能看見 IP 位址和連線時間等中繼資料。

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
