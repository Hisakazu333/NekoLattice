# NekoLattice

[English](README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [Русский](README.ru.md) · [Español](README.es.md) · [Português (Brasil)](README.pt-BR.md)

Mit NekoLattice schickst du Dateien, Ordner und Text direkt zwischen Macs und Windows-PCs. Im selben lokalen Netzwerk brauchst du dafür weder ein Konto noch einen Cloudspeicher.

[Download](https://github.com/Hisakazu333/NekoLattice/releases) · [Anleitung auf Englisch](docs/guides/transfer.en.md) · [Mitmachen](CONTRIBUTING.md)

## Installation

Installiere [v0.1.1](https://github.com/Hisakazu333/NekoLattice/releases/tag/v0.1.1) auf beiden Rechnern. Diese Version heißt **NekoDrop** und hat eine chinesische Benutzeroberfläche.

| Rechner | Installationsdatei |
| --- | --- |
| Mac mit Apple-Chip | `NekoDrop_0.1.1_aarch64.dmg` |
| Intel-Mac | `NekoDrop_0.1.1_x64.dmg` |
| Windows 10 oder 11, x64 | `NekoDrop_0.1.1_x64-setup.exe` |

> [!CAUTION]
> Lade die App nur von [GitHub Releases](https://github.com/Hisakazu333/NekoLattice/releases) in diesem Repository herunter. Die Dateien für v0.1.1 sind unsigniert. Vergleiche die Prüfsumme mit dem passenden Eintrag in `SHA256SUMS.txt`.
> `neko-drop[.]com` gibt sich als Projektseite aus. Führe keine Dateien von dort aus und umgehe keine Systemwarnungen. Siehe [#270](https://github.com/Hisakazu333/NekoLattice/issues/270).

NekoDrop v0.1.1 sucht nicht automatisch nach Updates. Lies vor dem Wechsel zu NekoLattice die [Hinweise zum Upgrade auf v0.2.0](docs/release-notes/v0.2.0.md#upgrading-from-nekodrop) (Englisch).

## Eine Datei senden

1. Verbinde beide Rechner mit demselben lokalen Netzwerk. Aktiviere den Empfang auf dem Zielrechner. Kopiere den LAN-Verbindungscode (局域网连接码) aus den Einstellungen (设置) und gib ihn nur an den Absender weiter.
2. Wähle auf dem anderen Rechner **通过连接码发送** (per Code senden). Füge den Code ein und wähle eine Datei. In v0.1.1 hat ein ausgewähltes Gerät Vorrang. Halte den Mauszeiger über die Sendetaste und sende nur, wenn der Hinweis **通过连接码发送** anzeigt.
3. Prüfe am Zielrechner Absender, Dateinamen und Größe. Klicke auf **接收** (annehmen). Den Zielordner findest du in den Einstellungen.

Ein Code koppelt die Rechner nicht. Sind sie schon gekoppelt, kannst du die Datei auf den Gerätenamen in der Seitenleiste ziehen.

Bei getrennten Netzwerken aktiviere auf dem Zielrechner den netzübergreifenden Empfang und verwende den zugehörigen Code. Auch im Direktmodus des Empfängers kann der Sender mit v0.1.1 Kontakt zu n0 aufnehmen. Öffentliche Relays leiten nur verschlüsselte Daten weiter, sehen aber IP-Adressen und Verbindungszeiten.

## Entwicklungsversion

![Auf Work Mac ist Studio PC als Ziel ausgewählt](docs/assets/desktop/de.png)

Das Beispiel zeigt eine zusätzliche Freigabe für den Ordner `Design` auf Studio PC. Zum Senden von Dateien brauchst du keine Ordnerfreigabe.

Der experimentelle [Remote-Arbeitsbereich](docs/dev/REMOTE_WORKSPACE.md) funktioniert nur im LAN. Auf dem freigebenden Rechner wählst du den Ordner und erteilst jedem Gerät einzeln Zugriff. Standardmäßig gilt der Lesezugriff bis zum Beenden der App auf diesem Rechner. Ein isoliertes Terminal erfordert eine eigene Bestätigung.

Installiere Rust Stable, Node.js 22 LTS und die [Voraussetzungen für Tauri 2](https://v2.tauri.app/start/prerequisites/). Führe im Stammverzeichnis des Repositorys diese Befehle aus.

```sh
npm ci
npm run tauri dev
```

Nenne bei einer [Fehlermeldung](https://github.com/Hisakazu333/NekoLattice/issues/new/choose) System, App-Version und Schritte zum Nachstellen. Melde Sicherheitslücken [vertraulich](SECURITY.md). Richte Pull Requests an `develop`.

[Dokumentation](docs/README.md) · [Funktionsumfang](docs/product/STATUS.md) · [Apache-2.0](LICENSE) · [Drittlizenzen](THIRD_PARTY_NOTICES.md)
