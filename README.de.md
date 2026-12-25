# NekoLattice

[English](README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [Русский](README.ru.md) · [Español](README.es.md) · [Português (Brasil)](README.pt-BR.md)

Mit NekoLattice schickst du Dateien, Ordner und Text direkt zwischen Macs und Windows-PCs. Im selben lokalen Netzwerk brauchst du dafür weder ein Konto noch einen Cloudspeicher.

[Download](https://github.com/Hisakazu333/NekoLattice/releases) · [Anleitung auf Englisch](docs/guides/transfer.en.md) · [Mitmachen](CONTRIBUTING.md)

## Installation

Installiere die App auf beiden Rechnern. Bei der Veröffentlichung von [v0.1.1](https://github.com/Hisakazu333/NekoLattice/releases/tag/v0.1.1) hieß das Projekt noch **NekoDrop**.

| Rechner | Installationsdatei |
| --- | --- |
| Mac mit Apple-Chip | `NekoDrop_0.1.1_aarch64.dmg` |
| Intel-Mac | `NekoDrop_0.1.1_x64.dmg` |
| Windows 10 oder 11, x64 | `NekoDrop_0.1.1_x64-setup.exe` |

> [!CAUTION]
> Lade die App nur von [GitHub Releases](https://github.com/Hisakazu333/NekoLattice/releases) in diesem Repository herunter. Die Dateien für v0.1.1 sind unsigniert. Vergleiche die Prüfsumme mit dem passenden Eintrag in `SHA256SUMS.txt`.
> `neko-drop[.]com` gibt sich als Projektseite aus. Führe keine Dateien von dort aus und umgehe keine Systemwarnungen. Siehe [#270](https://github.com/Hisakazu333/NekoLattice/issues/270).

## Eine Datei senden

1. Öffne die App auf beiden Rechnern und schalte den Empfang ein. Prüfe den Zielordner auf dem empfangenden Rechner.
2. Wähle den anderen Rechner aus und fordere die Kopplung an. Bestätige sie nur, wenn auf beiden Bildschirmen derselbe Code steht.
3. Ziehe die Datei in der Seitenleiste auf den Namen des anderen Rechners. Prüfe dort Dateinamen und Größe und nimm die Übertragung an.

Fehlt der andere Rechner in der Liste? Kopiere seinen Verbindungscode aus den Einstellungen und füge ihn beim Sender ein. Damit kannst du die Datei ohne Kopplung schicken.

Bei getrennten Netzwerken muss der Empfänger den netzübergreifenden Empfang einschalten und seinen Code vertraulich weitergeben. Ein öffentliches n0-Relay leitet nur verschlüsselte Daten weiter, sieht aber IP-Adressen und Verbindungszeiten.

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
