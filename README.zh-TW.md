# NekoLattice

<p align="center">
  <img src="apps/desktop/src-tauri/icons/icon.png" alt="NekoLattice" width="128" height="128" />
</p>

**Languages:** [English](README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [Русский](README.ru.md) · [Español](README.es.md) · [Português (Brasil)](README.pt-BR.md)

[![官方網站](https://img.shields.io/badge/website-cuyitech.com-4b62b6)](https://www.cuyitech.com/nekolattice/)
[![CI](https://github.com/Hisakazu333/NekoLattice/actions/workflows/ci.yml/badge.svg)](https://github.com/Hisakazu333/NekoLattice/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/Hisakazu333/NekoLattice)](https://github.com/Hisakazu333/NekoLattice/releases)
[![Platform](https://img.shields.io/badge/platform-macOS%20%7C%20Windows-lightgrey)](docs/product/STATUS.md)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)

**面向人與 AI Agent 的開源跨裝置通訊與個人分散式運算底座。**

在 macOS 與 Windows 之間直接傳送檔案、資料夾、文字與結構化資料包，或在已配對裝置之間按權限存取遠端工作區與隔離終端機。區域網路自動探索，跨網路可選 iroh / QUIC 直連或公共中繼，不依賴雲端硬碟。

NekoLattice 是 **NekoLattice Core / Protocol** 的獨立桌面實作，也是後續 **NekoPapa**（桌面 AI Agent）與 **NekoBuddy**（行動端）共用裝置身分、加密工作階段、傳輸與操作契約的技術基礎。

> 原 NekoDrop 更名為 NekoLattice，原 NekoLink 更名為 NekoLattice Core。既有協定、裝置身分與本機設定維持相容，詳見[品牌遷移說明](docs/dev/BRAND_MIGRATION.md)。

> [!CAUTION]
> **安全公告（2026-12-08）：** `neko-drop[.]com` 及任何其他第三方下載站皆非官方發佈管道（見 [Issue #270](https://github.com/Hisakazu333/NekoLattice/issues/270) · [官網安全公告](https://www.cuyitech.com/security/#adv-20261208)）。請勿下載或執行非官方站點安裝檔，不要繞過 SmartScreen 或授予系統管理員權限。官方安裝檔僅透過[北京醋一科技官網（www.cuyitech.com/nekolattice/#download）](https://www.cuyitech.com/nekolattice/#download)與官方 [GitHub Releases](https://github.com/Hisakazu333/NekoLattice/releases) 發行，安裝前請核對官網校驗值與同版本的 `SHA256SUMS.txt`。若已執行可疑安裝檔，請停止使用、斷開網路並檢查裝置。

---

![在 Work Mac 選取 Studio PC，準備傳送檔案](docs/assets/desktop/zh-TW.png)

*上圖使用範例裝置；`Design` 是 Studio PC 另外授權的共享資料夾，一般傳檔不須開啟共享。*

## 現在能做什麼

完整功能邊界與已知限制見 [STATUS.md](docs/product/STATUS.md)。

| 領域 | 現況 | 說明 |
| --- | --- | --- |
| **檔案、資料夾與文字** | 可用 | 拖放直傳、`⌘N`/`Ctrl+N` 合併傳送說明與附件、收件欄跨頁處理、SHA-256 校驗、斷點續傳、持久佇列與限速 |
| **區域網路與跨網連線** | 可用 | mDNS 自動探索、收件碼 / `IP:連接埠`；跨網路收件預設關閉，支援 iroh / QUIC 直連或可選 n0 公共中繼 |
| **身分與加密** | 可用 | 長期 Ed25519 身分、短碼配對、X25519 + HKDF-SHA256 認證加密工作階段與逐區塊加密檔案流（舊明文僅限手動接收一般檔案） |
| **遠端工作區** | 實驗中（僅 LAN） | 共享端選擇資料夾並逐裝置授權，預設唯讀、結束即失效；支援瀏覽、編輯、續傳與存取紀錄；隔離終端機需另行核准與本機 Docker（[使用說明](docs/dev/REMOTE_WORKSPACE.md)） |
| **資料包與 Local Bridge** | 部分可用 | 結構化打包（`session` / `skill` / `workspace` / `agent_profile` / `config_snapshot`）、暫存、匯入衝突策略與內容核對撤回；僅 loopback 的 `POST /bridge/request` 供本機應用限時授權接入（[資料包規範](docs/dev/BUNDLE_SPEC.md) · [Adapter 規範](docs/dev/ADAPTER_SPEC.md)） |
| **命令列工具（Sidecar）** | 可用 | 無介面 `plan` / `send` / `receive` / `receive-iroh` / `text` |
| **NekoPapa / NekoBuddy / MCP** | 規劃中 | 跨裝置 Agent 任務委託、行動端接續、本機開源 MCP Server 與個人分散式運算探索（[長期願景](docs/product/VISION.md) · [路線圖](docs/product/ROADMAP.md)） |

## 架構概覽

NekoLattice Core 提供應用無關的通訊與安全契約，不綁定特定模型、Agent 框架或私有資料庫。

```mermaid
flowchart TD
    ND["NekoLattice · Transfer / remote workspace"]
    NP["NekoPapa · Desktop agent (planned)"]
    NB["NekoBuddy · Mobile (planned)"]
    APP["Other local apps / scripts"]
    UI["Tauri 2 / React 19"]
    BR["Local Bridge / Adapter (partial)"]
    SDK["Mobile & agent integration (planned)"]
    ND --> UI
    NP -.-> BR
    NB -.-> SDK
    APP --> BR
    subgraph NL["NekoLattice Core"]
        ID["Identity / trusted pairing"]
        SES["Authenticated encrypted sessions / envelopes / capabilities"]
        DATA["Files / text / bundles"]
        OPS["Remote workspace (experimental) / tasks (planned)"]
        TRANS["Transport abstraction"]
        ID --> SES
        SES --> DATA
        SES --> OPS
        DATA --> TRANS
        OPS --> TRANS
    end
    UI --> ID
    BR --> ID
    SDK -.-> ID
    TRANS --> TCP["mDNS + TCP · LAN"]
    TRANS --> IROH["iroh / QUIC · cross-network"]
    IROH --> DIRECT["Direct NAT traversal"]
    IROH --> RELAY["Optional n0 public relay"]
```

*實線為現有路徑，虛線為規劃。遠端工作區目前僅支援區域網路 TCP。*

* **桌面端**：Tauri 2、React 19、TypeScript、Vite（`apps/desktop`）
* **Rust 核心**：`nekolattice-core`、`nekolattice-protocol`、`nekolattice-network`、`nekolattice-service`、`nekolattice-storage`、`nekolattice-sidecar`。詳見[架構](docs/dev/ARCHITECTURE.md)與[模組索引](docs/dev/MODULES.md)。

## 下載與安裝

* **官方管道**：[北京醋一科技官網（www.cuyitech.com/nekolattice/#download）](https://www.cuyitech.com/nekolattice/#download)為 NekoLattice 官方發行管道（由北京醋一科技有限公司提供官方發行與維護支援，直連官方安裝檔並公佈 SHA-256 校驗值）；本 GitHub 倉庫負責原始碼、社群開發與 [GitHub Releases](https://github.com/Hisakazu333/NekoLattice/releases) 版本發佈。
* **支援平台**：macOS（Apple Silicon / Intel DMG）、Windows 10 / 11 x64（NSIS 安裝檔）；Linux 可從原始碼建置無介面 CLI。並非 AirDrop / Quick Share / LocalSend 原生互通客戶端，雙方皆須使用相容版本。
* **最新版本**：[官網下載頁（v0.2.0）](https://www.cuyitech.com/nekolattice/#download) · [GitHub Releases（v0.2.0）](https://github.com/Hisakazu333/NekoLattice/releases/tag/v0.2.0) · [使用指南（簡體中文）](docs/guides/transfer.md)。從 NekoDrop v0.1.1 升級前請先閱讀 [v0.2.0 升級說明](docs/release-notes/v0.2.0.md#从-nekodrop-升级)（v0.1.1 不會自動檢查更新）。
* **核對安裝檔**：安裝檔目前未簽章，安裝前請對照官網下載頁與同版本的 [`SHA256SUMS.txt`](https://github.com/Hisakazu333/NekoLattice/releases/download/v0.2.0/SHA256SUMS.txt)（macOS 用 `shasum -a 256 <檔案>`，Windows PowerShell 用 `Get-FileHash <檔案> -Algorithm SHA256`）。

**跨網與隱私邊界**：跨網路收件預設關閉。使用 n0 公共中繼時內容端對端加密，但中繼可見雙方 IP 位址與連線時間；v0.1.1 傳送端即便在接收端選擇直連時仍可能連上 n0。系統鑰匙圈金鑰儲存、金鑰輪替與安裝檔簽章仍在規劃中（[安全模型](docs/dev/SECURITY.md)）。

## 開發與文件

```bash
npm ci
npm run build
cargo test --workspace
npm run tauri dev
```

無介面 CLI：`cargo run -p nekolattice-sidecar -- --help`（`receive-iroh` 不處理配對確認，僅用於受控環境）。打包指令：macOS `./scripts/package-desktop.sh --dmg`，Windows `npm run package:windows -- -Bundles nsis`。

* **使用與發佈**：[傳輸指南](docs/guides/transfer.md) · [資料包指南](docs/guides/bundles.md) · [遠端工作區](docs/dev/REMOTE_WORKSPACE.md) · [更新日誌](CHANGELOG.md) · [品牌遷移](docs/dev/BRAND_MIGRATION.md)
* **規劃與狀態**：[目前狀態](docs/product/STATUS.md) · [產品定義](docs/product/PRODUCT.md) · [路線圖](docs/product/ROADMAP.md) · [長期願景](docs/product/VISION.md)
* **開發與協定**：[開發指南](docs/dev/DEVELOPMENT.md) · [架構](docs/dev/ARCHITECTURE.md) · [模組索引](docs/dev/MODULES.md) · [協定](docs/dev/PROTOCOL.md) · [安全模型](docs/dev/SECURITY.md) · [測試矩陣](docs/testing/LARGE_FILE_TRANSFER_MATRIX.md) · [文件索引](docs/README.md)

## 貢獻與授權

歡迎提交 Issue、Fork 與 PR。較大設計請先開 Issue 討論；Fork 後從上游 `develop` 建立分支並向 `develop` 提 PR（[CONTRIBUTING.md](CONTRIBUTING.md) · [AGENTS.md](AGENTS.md)）。公開記錄請先移除收件碼、私鑰與個人路徑；未公開漏洞請依 [SECURITY.md](SECURITY.md) 私下通報。

參與屬自願無薪開源協作。**僅倉庫擁有者 [@Hisakazu333](https://github.com/Hisakazu333) 可合併上游 PR、管理權限及發佈版本**（[GOVERNANCE.md](GOVERNANCE.md)）。

本倉庫採用 [Apache License 2.0](LICENSE) 授權，第三方元件授權見 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。官方發行與維護支援由北京醋一科技有限公司透過[公司官網](https://www.cuyitech.com/nekolattice/)提供，並保留全部社群貢獻者署名。NekoLattice 與未授權下載站點無關；NekoPapa 與 NekoBuddy 各自保有獨立授權與發佈政策。

[![Star History Chart](https://api.star-history.com/svg?repos=Hisakazu333/NekoLattice&type=Date)](https://star-history.com/#Hisakazu333/NekoLattice&Date)
