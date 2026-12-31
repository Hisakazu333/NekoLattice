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

**Infrastructure open source de communication inter-appareils et d'informatique distribuée personnelle, pour les humains et les agents IA.**

Transférez directement fichiers, dossiers, textes et bundles structurés entre macOS et Windows, ou accordez à un appareil appairé un accès ciblé à un espace de travail distant et un terminal isolé. Découverte automatique sur le réseau local ; transfert inter-réseaux optionnel via iroh / QUIC direct ou relais public, sans cloud.

NekoLattice est l'application desktop autonome basée sur **NekoLattice Core / Protocol**, socle commun prévu pour **NekoPapa** (agent IA desktop) et **NekoBuddy** (mobile). Ces produits partagent identité d'appareil, sessions chiffrées, transport et contrats d'opération au lieu de maintenir des piles séparées.

> Anciennement NekoDrop / NekoLink. Les formats réseau, identités d'appareil et réglages locaux restent compatibles. Voir la [migration de marque](docs/dev/BRAND_MIGRATION.en.md).

> [!CAUTION]
> **Avis de sécurité (2026-12-08) :** `neko-drop[.]com` et tout autre site tiers de téléchargement ne sont pas des canaux officiels ([Issue #270](https://github.com/Hisakazu333/NekoLattice/issues/270) · [Avis de sécurité](https://www.cuyitech.com/security/#adv-20261208)). Ne téléchargez ni n'exécutez aucun installeur de sites non officiels, ne contournez pas SmartScreen et n'accordez pas de droits administrateur. Téléchargez uniquement depuis le [site officiel (www.cuyitech.com/nekolattice/#download)](https://www.cuyitech.com/nekolattice/#download) ou [GitHub Releases](https://github.com/Hisakazu333/NekoLattice/releases) et vérifiez les empreintes SHA-256 / `SHA256SUMS.txt`. Si vous avez déjà lancé un fichier suspect, cessez de l'utiliser, déconnectez le réseau et inspectez l'appareil.

---

![Envoi depuis Work Mac vers Studio PC](docs/assets/desktop/fr.png)

*Appareils d'exemple. `Design` est un dossier partagé explicitement par Studio PC ; un transfert de fichiers classique ne nécessite aucun partage de dossier.*

## Fonctionnalités actuelles

Voir [STATUS.md](docs/product/STATUS.en.md) pour le périmètre complet et les limites connues.

| Domaine | État | Détails |
| --- | --- | --- |
| **Fichiers, dossiers & texte** | Disponible | Glisser-déposer, `⌘N`/`Ctrl+N` note + pièces jointes, panneau Réception multi-pages, vérification SHA-256, reprise sur offset, file persistante et limitation de débit |
| **LAN & inter-réseaux** | Disponible | Découverte mDNS, codes de réception et `IP:port` ; réception inter-réseaux désactivée par défaut, avec iroh / QUIC direct ou relais public n0 optionnel |
| **Identité & chiffrement** | Disponible | Identité Ed25519 persistante, appairage par code court, sessions authentifiées X25519 + HKDF-SHA256 et flux chiffrés par blocs (l'ancien mode clair exige une validation manuelle) |
| **Espace de travail distant** | Expérimental (LAN) | L'hôte choisit un dossier et autorise chaque appareil ; lecture seule par défaut jusqu'à la fermeture ; navigation, édition, copie reprenable et journal d'accès ; terminal isolé sur approbation dédiée et Docker local ([guide](docs/dev/REMOTE_WORKSPACE.en.md)) |
| **Bundles & Local Bridge** | Partiel | Paquets structurés (`session`, `skill`, `workspace`, `agent_profile`, `config_snapshot`) avec staging, gestion de conflits et retour arrière vérifié ; `POST /bridge/request` limité au loopback avec autorisations confirmées ([Bundle](docs/dev/BUNDLE_SPEC.en.md) · [Adapter](docs/dev/ADAPTER_SPEC.en.md)) |
| **CLI sans interface** | Disponible | `plan`, `send`, `receive`, `receive-iroh` et `text` via `nekolattice-sidecar` |
| **NekoPapa / NekoBuddy / MCP** | Prévu | Délégation de tâches d'agents entre appareils, relais mobile, serveur MCP open source local et tissu de calcul personnel ([Vision](docs/product/VISION.en.md) · [Feuille de route](docs/product/ROADMAP.en.md)) |

## Architecture

NekoLattice Core définit des contrats de communication et de sécurité neutres, indépendants de tout modèle, framework d'agent ou base de données privée.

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

*Les traits pleins sont implémentés, les pointillés sont prévus. L'espace de travail distant n'utilise actuellement que TCP sur le LAN.*

* **Desktop** : Tauri 2, React 19, TypeScript, Vite (`apps/desktop`)
* **Crates Rust** : `nekolattice-core`, `nekolattice-protocol`, `nekolattice-network`, `nekolattice-service`, `nekolattice-storage`, `nekolattice-sidecar`. Voir [Architecture](docs/dev/ARCHITECTURE.md) et [Carte du code](docs/dev/MODULES.md).

## Téléchargement et installation

* **Canaux officiels** : Le [site officiel de Cuyi Technology (www.cuyitech.com/nekolattice/#download)](https://www.cuyitech.com/nekolattice/#download) est le canal de distribution officiel de NekoLattice (distribution et maintenance par Beijing Cuyi Technology Co., Ltd., avec liens directs vers les installeurs officiels et empreintes SHA-256) ; ce dépôt GitHub héberge le code open source, le développement communautaire et [GitHub Releases](https://github.com/Hisakazu333/NekoLattice/releases).
* **Plateformes** : macOS (DMG Apple Silicon / Intel), Windows 10 / 11 x64 (installeur NSIS) ; CLI Linux compilable depuis les sources. NekoLattice n'est pas compatible nativement avec AirDrop, Quick Share ou LocalSend — les deux appareils doivent utiliser un client compatible.
* **Dernière version** : [Page de téléchargement officielle (v0.2.0)](https://www.cuyitech.com/nekolattice/#download) · [GitHub Releases (v0.2.0)](https://github.com/Hisakazu333/NekoLattice/releases/tag/v0.2.0) · [Guide de transfert (EN)](docs/guides/transfer.en.md). Pour migrer depuis NekoDrop v0.1.1, lisez les [notes de mise à niveau v0.2.0](docs/release-notes/v0.2.0.md#upgrading-from-nekodrop) (v0.1.1 ne vérifie pas les mises à jour automatiquement).
* **Vérification** : Les installeurs ne sont pas encore signés. Vérifiez l'empreinte sur la page officielle et dans [`SHA256SUMS.txt`](https://github.com/Hisakazu333/NekoLattice/releases/download/v0.2.0/SHA256SUMS.txt) avant installation (`shasum -a 256 <fichier>` sur macOS ; `Get-FileHash <fichier> -Algorithm SHA256` dans PowerShell Windows).

**Limites réseau & confidentialité** : La réception inter-réseaux est désactivée par défaut. Les relais publics n0 ne relayent que du texte chiffré, mais peuvent observer adresses IP et horaires de connexion ; un expéditeur v0.1.1 peut encore contacter n0 même si le récepteur choisit le mode direct. Le stockage des clés privées dans le trousseau système, la rotation de clés et la signature des installeurs restent à venir ([modèle de sécurité](docs/dev/SECURITY.md)).

## Développement et documentation

```bash
npm ci
npm run build
cargo test --workspace
npm run tauri dev
```

CLI sans interface : `cargo run -p nekolattice-sidecar -- --help` (`receive-iroh` ne gère pas la confirmation d'appairage ; à réserver aux environnements contrôlés). Empaquetage : `./scripts/package-desktop.sh --dmg` (macOS), `npm run package:windows -- -Bundles nsis` (Windows).

* **Guides & versions** : [Transfert (EN)](docs/guides/transfer.en.md) · [Bundles](docs/guides/bundles.en.md) · [Espace de travail distant](docs/dev/REMOTE_WORKSPACE.en.md) · [Journal des changements](CHANGELOG.md) · [Migration](docs/dev/BRAND_MIGRATION.en.md)
* **Produit & feuille de route** : [État](docs/product/STATUS.en.md) · [Produit](docs/product/PRODUCT.en.md) · [Feuille de route](docs/product/ROADMAP.en.md) · [Vision](docs/product/VISION.en.md)
* **Ingénierie** : [Développement](docs/dev/DEVELOPMENT.en.md) · [Architecture](docs/dev/ARCHITECTURE.md) · [Modules](docs/dev/MODULES.md) · [Protocole](docs/dev/PROTOCOL.md) · [Sécurité](docs/dev/SECURITY.md) · [Matrice de tests](docs/testing/LARGE_FILE_TRANSFER_MATRIX.md) · [Index complet](docs/README.en.md)

## Contribution et licence

Issues, forks et pull requests sont les bienvenus. Discutez d'abord des changements importants dans une issue ; créez une branche depuis `develop` en amont et ciblez `develop` ([CONTRIBUTING.md](CONTRIBUTING.md) · [AGENTS.md](AGENTS.md)). Supprimez codes, clés et chemins personnels des journaux publics ; signalez toute faille non divulguée en privé via [SECURITY.md](SECURITY.md).

La participation est volontaire et bénévole. **Seul le propriétaire du dépôt ([@Hisakazu333](https://github.com/Hisakazu333)) peut fusionner des PR en amont, gérer les accès ou publier des versions** ([GOVERNANCE.md](GOVERNANCE.md)).

Sous licence [Apache License 2.0](LICENSE) ; voir [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) pour les composants tiers. La distribution officielle et la maintenance sont assurées par Beijing Cuyi Technology Co., Ltd. ([www.cuyitech.com/nekolattice/](https://www.cuyitech.com/nekolattice/)), tout en préservant l'attribution des contributeurs de la communauté. NekoLattice n'a aucun lien avec les sites de téléchargement non autorisés. NekoPapa et NekoBuddy disposent de leurs propres licences et politiques de publication.

[![Star History Chart](https://api.star-history.com/svg?repos=Hisakazu333/NekoLattice&type=Date)](https://star-history.com/#Hisakazu333/NekoLattice&Date)
