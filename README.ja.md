# NekoLattice

<p align="center">
  <img src="apps/desktop/src-tauri/icons/icon.png" alt="NekoLattice" width="128" height="128" />
</p>

**Languages:** [English](README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [Русский](README.ru.md) · [Español](README.es.md) · [Português (Brasil)](README.pt-BR.md)

[![Website](https://img.shields.io/badge/website-cuyitech.com-4b62b6)](https://www.cuyitech.com/nekolattice/)
[![CI](https://github.com/Hisakazu333/NekoLattice/actions/workflows/ci.yml/badge.svg)](https://github.com/Hisakazu333/NekoLattice/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/Hisakazu333/NekoLattice)](https://github.com/Hisakazu333/NekoLattice/releases)
[![Platform](https://img.shields.io/badge/platform-macOS%20%7C%20Windows-lightgrey)](docs/product/STATUS.en.md)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)

**人と AI エージェントのための、オープンソースなデバイス間通信・個人分散コンピューティング基盤。**

macOS と Windows 間でファイル、フォルダ、テキスト、構造化バンドルを直接転送し、ペアリング済みデバイス間で権限付きのリモートワークスペースや隔離ターミナルを利用できます。LAN 内は自動検出、ネットワーク越しはクラウド不要で iroh / QUIC 直接接続または任意の公開リレーに対応します。

NekoLattice は **NekoLattice Core / Protocol** の独立デスクトップ実装であり、今後 **NekoPapa**（デスクトップ AI エージェント）や **NekoBuddy**（モバイル）がデバイス ID・暗号化セッション・転送・操作契約を共有するための土台です。

> 旧名 NekoDrop / NekoLink から改称しました。既存の通信形式・デバイス ID・ローカル設定はそのまま互換です。詳細は[ブランド移行ガイド](docs/dev/BRAND_MIGRATION.en.md)を参照してください。

> [!CAUTION]
> **セキュリティ注意喚起（2026-12-08）：** `neko-drop[.]com` やその他の非公式ダウンロードサイトは公式配布元ではありません（[Issue #270](https://github.com/Hisakazu333/NekoLattice/issues/270) · [セキュリティ告知](https://www.cuyitech.com/security/#adv-20261208)）。非公式サイトのインストーラを実行したり、SmartScreen の回避や管理者権限の付与を行わないでください。公式版は[公式サイト（www.cuyitech.com/nekolattice/#download）](https://www.cuyitech.com/nekolattice/#download)または [GitHub Releases](https://github.com/Hisakazu333/NekoLattice/releases) のみから入手し、公開 SHA-256 / `SHA256SUMS.txt` で検証してください。不審なファイルを実行済みの場合は利用を止め、ネットワークを切断して端末を調査してください。

---

![Work Mac から Studio PC にファイルを送る画面](docs/assets/desktop/ja.png)

*画面はサンプルデバイスです。`Design` は Studio PC が個別に許可した共有フォルダであり、通常のファイル転送に共有設定は不要です。*

## 現在の機能

詳細な対応範囲と制限事項は [STATUS.md](docs/product/STATUS.en.md) を参照してください。

| 領域 | 状態 | 内容 |
| --- | --- | --- |
| **ファイル・フォルダ・テキスト** | 利用可能 | ドラッグ＆ドロップ、`⌘N`/`Ctrl+N` でメモと添付の同時送信、ページ横断の受信パネル、SHA-256 検証、レジューム、永続キュー、速度制限 |
| **LAN・ネットワーク越し接続** | 利用可能 | mDNS 自動検出、受信コード・`IP:ポート`；クロスネットワーク受信は既定オフで、iroh / QUIC 直接接続または任意の n0 公開リレーに対応 |
| **ID と暗号化** | 利用可能 | 永続 Ed25519 ID、短縮コードペアリング、X25519 + HKDF-SHA256 認証付き暗号化セッション、ブロック単位暗号化（旧平文は通常ファイルの手動承認のみ） |
| **リモートワークスペース** | 実験的（LAN のみ） | ホストがフォルダを選びデバイス単位で許可（既定は読み取り専用、終了時に失効）；閲覧・編集・再開可能なコピー・アクセス履歴；隔離ターミナルは個別承認とローカル Docker が必要（[ガイド](docs/dev/REMOTE_WORKSPACE.en.md)） |
| **バンドルと Local Bridge** | 一部利用可能 | 構造化パッケージ（`session` / `skill` / `workspace` / `agent_profile` / `config_snapshot`）のステージング・競合処理・検証付きロールバック；loopback 限定 `POST /bridge/request` によるローカルアプリ連携（[Bundle 仕様](docs/dev/BUNDLE_SPEC.en.md) · [Adapter 仕様](docs/dev/ADAPTER_SPEC.en.md)） |
| **ヘッドレス CLI** | 利用可能 | `nekolattice-sidecar` による `plan` / `send` / `receive` / `receive-iroh` / `text` |
| **NekoPapa / NekoBuddy / MCP** | 計画中 | デバイス間エージェントタスク委任、モバイル連携、ローカル公開 MCP サーバー、Personal Computing Fabric（[ビジョン](docs/product/VISION.en.md) · [ロードマップ](docs/product/ROADMAP.en.md)） |

## アーキテクチャ

NekoLattice Core は特定のモデル、エージェントフレームワーク、独自データベースに依存しない共通の通信・セキュリティ契約を提供します。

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

*実線は実装済み、破線は計画中です。リモートワークスペースは現在 LAN TCP のみ対応しています。*

* **デスクトップ**：Tauri 2、React 19、TypeScript、Vite（`apps/desktop`）
* **Rust クレート**：`nekolattice-core`、`nekolattice-protocol`、`nekolattice-network`、`nekolattice-service`、`nekolattice-storage`、`nekolattice-sidecar`。詳細は[アーキテクチャ](docs/dev/ARCHITECTURE.md)と[コード一覧](docs/dev/MODULES.md)を参照してください。

## ダウンロードとインストール

* **公式配布チャネル**：[Cuyi Technology 公式サイト（www.cuyitech.com/nekolattice/#download）](https://www.cuyitech.com/nekolattice/#download)が公式配布ページです（北京醋一科技有限公司による公式配布・保守サポート、公式インストーラ直リンクと SHA-256 を掲載）。本 GitHub リポジトリではソースコード・コミュニティ開発・[GitHub Releases](https://github.com/Hisakazu333/NekoLattice/releases) を管理しています。
* **対応環境**：macOS（Apple Silicon / Intel DMG）、Windows 10 / 11 x64（NSIS インストーラ）。Linux はソースからヘッドレス CLI をビルド可能。AirDrop / Quick Share / LocalSend とのネイティブ互換はなく、双方に互換クライアントが必要です。
* **最新リリース**：[公式ダウンロードページ（v0.2.0）](https://www.cuyitech.com/nekolattice/#download) · [GitHub Releases（v0.2.0）](https://github.com/Hisakazu333/NekoLattice/releases/tag/v0.2.0) · [転送ガイド（英語）](docs/guides/transfer.en.md)。NekoDrop v0.1.1 からの移行は [v0.2.0 アップグレード手順](docs/release-notes/v0.2.0.md#upgrading-from-nekodrop) を確認してください（v0.1.1 は自動更新確認を行いません）。
* **ダウンロード検証**：インストーラは現在未署名です。導入前に公式ダウンロードページおよび同リリースの [`SHA256SUMS.txt`](https://github.com/Hisakazu333/NekoLattice/releases/download/v0.2.0/SHA256SUMS.txt) とハッシュを照合してください（macOS: `shasum -a 256 <file>`、Windows PowerShell: `Get-FileHash <file> -Algorithm SHA256`）。

**ネットワークとプライバシーの境界**：クロスネットワーク受信は既定で無効です。n0 公開リレーは暗号文のみを中継しますが、IP アドレスや接続時刻などのメタデータはリレーから観測可能です。v0.1.1 送信側は受信側が直連を選んでも n0 に接続する場合があります。OS キーチェーン保存・鍵ローテーション・署名付きリリースは今後の課題です（[セキュリティモデル](docs/dev/SECURITY.md)）。

## 開発とドキュメント

```bash
npm ci
npm run build
cargo test --workspace
npm run tauri dev
```

ヘッドレス CLI：`cargo run -p nekolattice-sidecar -- --help`（`receive-iroh` はペアリング確認を行わないため管理された環境でのみ使用）。パッケージング：macOS `./scripts/package-desktop.sh --dmg`、Windows `npm run package:windows -- -Bundles nsis`。

* **ガイド・リリース**：[転送ガイド](docs/guides/transfer.en.md) · [バンドル](docs/guides/bundles.en.md) · [リモートワークスペース](docs/dev/REMOTE_WORKSPACE.en.md) · [変更履歴](CHANGELOG.md) · [ブランド移行](docs/dev/BRAND_MIGRATION.en.md)
* **製品・計画**：[現在の状態](docs/product/STATUS.en.md) · [製品定義](docs/product/PRODUCT.en.md) · [ロードマップ](docs/product/ROADMAP.en.md) · [ビジョン](docs/product/VISION.en.md)
* **開発者向け**：[開発ガイド](docs/dev/DEVELOPMENT.en.md) · [アーキテクチャ](docs/dev/ARCHITECTURE.md) · [コード一覧](docs/dev/MODULES.md) · [プロトコル](docs/dev/PROTOCOL.md) · [セキュリティ](docs/dev/SECURITY.md) · [テスト行列](docs/testing/LARGE_FILE_TRANSFER_MATRIX.md) · [ドキュメント一覧](docs/README.en.md)

## コントリビューションとライセンス

Issue、Fork、PR を歓迎します。大きな変更は先に Issue で相談してください。Fork 後、上流 `develop` からブランチを切り `develop` 宛てに PR を作成します（[CONTRIBUTING.md](CONTRIBUTING.md) · [AGENTS.md](AGENTS.md)）。公開ログには受信コード・秘密鍵・個人パスを含めないでください。未公開の脆弱性は [SECURITY.md](SECURITY.md) に従い非公開で報告してください。

参加は任意の無償オープンソース協力です。**上流 PR のマージ、権限管理、公式リリースはリポジトリ所有者（[@Hisakazu333](https://github.com/Hisakazu333)）のみが行います**（[GOVERNANCE.md](GOVERNANCE.md)）。

ライセンスは [Apache License 2.0](LICENSE) です（サードパーティは [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)）。公式配布および保守サポートは北京醋一科技有限公司（[www.cuyitech.com/nekolattice/](https://www.cuyitech.com/nekolattice/)）が提供し、コミュニティ貢献者のクレジットは保持されます。NekoLattice は非公式配布サイトとは無関係です。NekoPapa および NekoBuddy のライセンス・リリース方針はそれぞれ独立しています。

[![Star History Chart](https://api.star-history.com/svg?repos=Hisakazu333/NekoLattice&type=Date)](https://star-history.com/#Hisakazu333/NekoLattice&Date)
