# NekoLattice

[English](README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [Русский](README.ru.md) · [Español](README.es.md) · [Português (Brasil)](README.pt-BR.md)

Mac と Windows PC の間で、ファイルやフォルダー、テキストを直接送受信できます。同じ LAN に接続していれば、アカウント登録もクラウドストレージも不要です。

[ダウンロード](https://github.com/Hisakazu333/NekoLattice/releases) · [使い方（英語）](docs/guides/transfer.en.md) · [開発に参加する](CONTRIBUTING.md)

## インストール

[v0.1.1](https://github.com/Hisakazu333/NekoLattice/releases/tag/v0.1.1) を両方のパソコンにインストールします。このバージョンの名称は **NekoDrop** で、画面は中国語（簡体字）です。

| 使用するパソコン | インストーラー |
| --- | --- |
| Apple シリコン搭載 Mac | `NekoDrop_0.1.1_aarch64.dmg` |
| Intel 搭載 Mac | `NekoDrop_0.1.1_x64.dmg` |
| Windows 10 / 11（x64） | `NekoDrop_0.1.1_x64-setup.exe` |

> [!CAUTION]
> 配布元はこのリポジトリの [GitHub Releases](https://github.com/Hisakazu333/NekoLattice/releases) のみです。v0.1.1 は未署名のため、同じリリースの `SHA256SUMS.txt` と照合してください。
> `neko-drop[.]com` は偽サイトです。そこで入手したファイルを実行したり、OS の警告を無視したりしないでください。詳しくは [#270](https://github.com/Hisakazu333/NekoLattice/issues/270) をご覧ください。

NekoDrop v0.1.1 は更新を自動で確認しません。NekoLattice に移行する前に、[v0.2.0 へのアップグレード手順](docs/release-notes/v0.2.0.md#upgrading-from-nekodrop)（英語）をご覧ください。

## ファイルを送る

1. 2 台を同じ LAN に接続します。受信側で受信を有効にし、設定（设置）から LAN 接続コード（局域网连接码）をコピーして、送信者だけに伝えます。
2. 送信側で「通过连接码发送」（コードで送信）を選び、コードを貼り付けてファイルを選択します。v0.1.1 では選択済みの端末が優先されます。送信ボタンにポインターを合わせ、「通过连接码发送」と表示された場合のみクリックします。
3. 受信側で送信者、ファイル名、サイズを確認し、「接收」（受信）をクリックします。保存先は設定で確認できます。

コードによる送信ではペアリングされません。ペアリング済みなら、サイドバーにある相手の端末名にファイルをドラッグできます。

別のネットワークから受け取る場合は、受信側でネットワーク間の受信を有効にして、専用のコードを使います。受信側が直接接続を選んでも、v0.1.1 の送信側が n0 に接続することがあります。公開リレーは暗号文だけを転送しますが、IP アドレスや接続時刻はリレーから見えます。

## 開発版を試す

![Work Mac から Studio PC にファイルを送る画面](docs/assets/desktop/ja.png)

画面は開発版の例です。Studio PC は `Design` フォルダーへのアクセスを別途許可しています。通常のファイル転送ではフォルダーを共有する必要はありません。

[リモートワークスペース](docs/dev/REMOTE_WORKSPACE.md) は LAN 内限定の実験機能です。共有側がフォルダーを選び、端末ごとに許可します。初期設定は読み取り専用で、共有側がアプリを終了すると権限が失効します。隔離されたターミナルの利用には別途承認が必要です。

安定版の Rust、Node.js 22 LTS、[Tauri 2 に必要なツール](https://v2.tauri.app/start/prerequisites/) を用意し、リポジトリのルートで次のコマンドを実行します。

```sh
npm ci
npm run tauri dev
```

[不具合の報告](https://github.com/Hisakazu333/NekoLattice/issues/new/choose)には OS、アプリのバージョン、再現手順を添えてください。脆弱性は[非公開で報告](SECURITY.md)してください。プルリクエストの送信先は `develop` です。

[ドキュメント](docs/README.md) · [実装状況](docs/product/STATUS.md) · [Apache-2.0](LICENSE) · [サードパーティライセンス](THIRD_PARTY_NOTICES.md)
