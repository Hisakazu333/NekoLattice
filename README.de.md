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

**Open-Source-Infrastruktur für geräteübergreifende Kommunikation und persönliches verteiltes Rechnen – für Menschen und KI-Agenten.**

Übertrage Dateien, Ordner, Text und strukturierte Bundles direkt zwischen macOS und Windows oder gewähre gekoppelten Geräten gezielten Zugriff auf einen Remote-Workspace und ein isoliertes Terminal. Geräte im LAN werden automatisch gefunden; über Netzwerkgrenzen hinweg nutzt NekoLattice optional direkte iroh/QUIC-Verbindungen oder öffentliche Relays – ganz ohne Cloud-Speicher.

NekoLattice ist die eigenständige Desktop-Implementierung von **NekoLattice Core / Protocol**, der gemeinsamen Grundlage für **NekoPapa** (Desktop-KI-Agent) und **NekoBuddy** (Mobil). Obere Produkte teilen Geräteidentität, verschlüsselte Sitzungen, Transport und Operationsverträge statt eigener Parallel-Stacks.

> Zuvor NekoDrop / NekoLink. Bestehende Protokollformate, Geräteidentitäten und lokale Einstellungen bleiben kompatibel. Siehe [Markenmigration](docs/dev/BRAND_MIGRATION.en.md).

> [!CAUTION]
> **Sicherheitshinweis (2026-12-08):** `neko-drop[.]com` und andere Drittanbieter-Downloadseiten sind keine offiziellen Vertriebskanäle ([Issue #270](https://github.com/Hisakazu333/NekoLattice/issues/270) · [Sicherheitshinweis](https://www.cuyitech.com/security/#adv-20261208)). Lade von dort keine Installer herunter, umgehe nicht SmartScreen und erteile keine Administratorrechte. Beziehe offizielle Installer ausschließlich über die [offizielle Website (www.cuyitech.com/nekolattice/#download)](https://www.cuyitech.com/nekolattice/#download) oder [GitHub Releases](https://github.com/Hisakazu333/NekoLattice/releases) und prüfe die SHA-256-Prüfsummen / `SHA256SUMS.txt`. Falls bereits eine verdächtige Datei ausgeführt wurde: Nutzung stoppen, Netzwerk trennen und das Gerät prüfen.

---

![Auf Work Mac ist Studio PC als Ziel ausgewählt](docs/assets/desktop/de.png)

*Beispielgeräte abgebildet. `Design` ist ein einzeln von Studio PC freigegebener Ordner; für normale Dateiübertragungen ist keine Ordnerfreigabe nötig.*

## Aktueller Funktionsumfang

Vollständigen Stand und bekannte Grenzen findest du in [STATUS.md](docs/product/STATUS.en.md).

| Bereich | Status | Details |
| --- | --- | --- |
| **Dateien, Ordner & Text** | Verfügbar | Drag-and-Drop, `⌘N`/`Ctrl+N` für Notiz + Anhänge, seitenübergreifendes Empfangs-Panel, SHA-256-Prüfung, Wiederaufnahme, persistente Warteschlange und Bandbreitenlimit |
| **LAN & Netzwerkübergreifend** | Verfügbar | mDNS-Erkennung, Empfangscodes und `IP:Port`; netzwerkübergreifender Empfang ist standardmäßig aus und unterstützt iroh/QUIC direkt oder optionale öffentliche n0-Relays |
| **Identität & Verschlüsselung** | Verfügbar | Dauerhafte Ed25519-Identität, Kurzcode-Kopplung, authentifizierte X25519 + HKDF-SHA256-Sitzungen und blockweise verschlüsselte Dateiströme (Legacy-Klartext nur mit manueller Freigabe) |
| **Remote-Workspace** | Experimentell (LAN) | Der Host wählt einen Ordner und vergibt Rechte pro Gerät; standardmäßig schreibgeschützt bis zum Beenden; Durchsuchen, Bearbeiten, fortsetzbare Kopien und Zugriffsprotokoll; isoliertes Terminal erfordert getrennte Freigabe und lokales Docker ([Anleitung](docs/dev/REMOTE_WORKSPACE.en.md)) |
| **Bundles & Local Bridge** | Teilweise | Strukturierte Pakete (`session`, `skill`, `workspace`, `agent_profile`, `config_snapshot`) mit Staging, Konfliktstrategien und verifiziertem Rollback; Loopback-only `POST /bridge/request` mit bestätigten Berechtigungen ([Bundle-Spezifikation](docs/dev/BUNDLE_SPEC.en.md) · [Adapter-Spezifikation](docs/dev/ADAPTER_SPEC.en.md)) |
| **Headless CLI** | Verfügbar | `plan`, `send`, `receive`, `receive-iroh` und `text` über `nekolattice-sidecar` |
| **NekoPapa / NekoBuddy / MCP** | Geplant | Geräteübergreifende Agenten-Aufgaben, mobile Übergabe, lokaler Open-Source-MCP-Server und Personal Computing Fabric ([Vision](docs/product/VISION.en.md) · [Roadmap](docs/product/ROADMAP.en.md)) |

## Architektur

NekoLattice Core definiert anwendungsneutrale Kommunikations- und Sicherheitsverträge ohne Bindung an ein bestimmtes Modell, Agenten-Framework oder eine private Datenbank.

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

*Durchgezogene Linien sind implementiert, gestrichelte geplant. Der Remote-Workspace nutzt derzeit nur LAN-TCP.*

* **Desktop**: Tauri 2, React 19, TypeScript, Vite (`apps/desktop`)
* **Rust-Crates**: `nekolattice-core`, `nekolattice-protocol`, `nekolattice-network`, `nekolattice-service`, `nekolattice-storage`, `nekolattice-sidecar`. Siehe [Architektur](docs/dev/ARCHITECTURE.md) und [Code-Übersicht](docs/dev/MODULES.md).

## Download und Installation

* **Offizielle Kanäle**: Die [offizielle Website von Cuyi Technology (www.cuyitech.com/nekolattice/#download)](https://www.cuyitech.com/nekolattice/#download) ist der offizielle Vertriebskanal von NekoLattice (offizielle Distribution und Pflege durch Beijing Cuyi Technology Co., Ltd., mit Direktlinks zu offiziellen Installern und SHA-256-Prüfsummen); dieses GitHub-Repository hostet Quellcode, Community-Entwicklung und [GitHub Releases](https://github.com/Hisakazu333/NekoLattice/releases).
* **Plattformen**: macOS (Apple Silicon / Intel DMG), Windows 10 / 11 x64 (NSIS-Installer); Linux-Headless-CLI aus dem Quellcode. Keine native AirDrop-, Quick-Share- oder LocalSend-Implementierung – beide Seiten benötigen einen kompatiblen Client.
* **Aktuelle Version**: [Offizielle Download-Seite (v0.2.0)](https://www.cuyitech.com/nekolattice/#download) · [GitHub Releases (v0.2.0)](https://github.com/Hisakazu333/NekoLattice/releases/tag/v0.2.0) · [Übertragungsanleitung (EN)](docs/guides/transfer.en.md). Beim Umstieg von NekoDrop v0.1.1 bitte zuerst die [Upgrade-Hinweise zu v0.2.0](docs/release-notes/v0.2.0.md#upgrading-from-nekodrop) lesen (v0.1.1 prüft nicht automatisch auf Updates).
* **Prüfsumme verifizieren**: Installer sind derzeit unsigniert. Vergleiche vor der Installation mit der offiziellen Download-Seite und [`SHA256SUMS.txt`](https://github.com/Hisakazu333/NekoLattice/releases/download/v0.2.0/SHA256SUMS.txt) (macOS: `shasum -a 256 <Datei>`, Windows PowerShell: `Get-FileHash <Datei> -Algorithm SHA256`).

**Datenschutz- & Netzwerkgrenzen**: Netzwerkübergreifender Empfang ist standardmäßig aus. Öffentliche n0-Relays leiten nur Chiffretext weiter, sehen aber IP-Adressen und Verbindungszeiten; ein v0.1.1-Sender kann n0 auch dann kontaktieren, wenn der Empfänger Direktmodus wählt. Speicherung privater Schlüssel im OS-Schlüsselbund, Schlüsselrotation und signierte Releases sind noch geplant ([Sicherheitsmodell](docs/dev/SECURITY.md)).

## Entwicklung und Dokumentation

```bash
npm ci
npm run build
cargo test --workspace
npm run tauri dev
```

Headless CLI: `cargo run -p nekolattice-sidecar -- --help` (`receive-iroh` überspringt die Kopplungsbestätigung; nur in kontrollierten Umgebungen verwenden). Paketierung: `./scripts/package-desktop.sh --dmg` (macOS), `npm run package:windows -- -Bundles nsis` (Windows).

* **Anleitungen & Releases**: [Übertragung (EN)](docs/guides/transfer.en.md) · [Bundles](docs/guides/bundles.en.md) · [Remote-Workspace](docs/dev/REMOTE_WORKSPACE.en.md) · [Changelog](CHANGELOG.md) · [Markenmigration](docs/dev/BRAND_MIGRATION.en.md)
* **Produkt & Planung**: [Status](docs/product/STATUS.en.md) · [Produktdefinition](docs/product/PRODUCT.en.md) · [Roadmap](docs/product/ROADMAP.en.md) · [Vision](docs/product/VISION.en.md)
* **Entwicklung**: [Development](docs/dev/DEVELOPMENT.en.md) · [Architektur](docs/dev/ARCHITECTURE.md) · [Module](docs/dev/MODULES.md) · [Protokoll](docs/dev/PROTOCOL.md) · [Sicherheit](docs/dev/SECURITY.md) · [Testmatrix](docs/testing/LARGE_FILE_TRANSFER_MATRIX.md) · [Dokumentationsindex](docs/README.en.md)

## Mitwirken und Lizenz

Issues, Forks und Pull Requests sind willkommen. Größere Änderungen bitte vorab in einem Issue besprechen; forken, Branch von Upstream `develop` anlegen und PR gegen `develop` öffnen ([CONTRIBUTING.md](CONTRIBUTING.md) · [AGENTS.md](AGENTS.md)). Codes, Schlüssel und persönliche Pfade aus öffentlichen Logs entfernen; unveröffentlichte Sicherheitslücken privat über [SECURITY.md](SECURITY.md) melden.

Die Mitarbeit ist freiwillig und unbezahlt. **Nur der Repository-Eigentümer ([@Hisakazu333](https://github.com/Hisakazu333)) darf Upstream-PRs mergen, Berechtigungen verwalten oder Releases veröffentlichen** ([GOVERNANCE.md](GOVERNANCE.md)).

Lizenziert unter [Apache License 2.0](LICENSE); Drittanbieter-Hinweise siehe [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Offizielle Distribution und Pflege erfolgen durch Beijing Cuyi Technology Co., Ltd. ([www.cuyitech.com/nekolattice/](https://www.cuyitech.com/nekolattice/)) unter Wahrung der Namensnennung aller Community-Mitwirkenden. NekoLattice steht in keiner Verbindung zu nicht autorisierten Download-Seiten. NekoPapa und NekoBuddy haben eigene Lizenz- und Release-Richtlinien.

[![Star History Chart](https://api.star-history.com/svg?repos=Hisakazu333/NekoLattice&type=Date)](https://star-history.com/#Hisakazu333/NekoLattice&Date)
