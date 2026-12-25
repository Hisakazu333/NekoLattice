# NekoLattice

[English](README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [Русский](README.ru.md) · [Español](README.es.md) · [Português (Brasil)](README.pt-BR.md)

Transférez des fichiers, des dossiers et du texte entre Mac et PC Windows. Sur le même réseau local, les deux machines communiquent directement, sans compte ni stockage en ligne.

[Télécharger](https://github.com/Hisakazu333/NekoLattice/releases) · [Guide en anglais](docs/guides/transfer.en.md) · [Contribuer](CONTRIBUTING.md)

## Installation

Installez l’application sur les deux ordinateurs. À la sortie de la [v0.1.1](https://github.com/Hisakazu333/NekoLattice/releases/tag/v0.1.1), le projet s’appelait encore **NekoDrop**.

| Ordinateur | Fichier à télécharger |
| --- | --- |
| Mac avec puce Apple | `NekoDrop_0.1.1_aarch64.dmg` |
| Mac Intel | `NekoDrop_0.1.1_x64.dmg` |
| Windows 10 ou 11, x64 | `NekoDrop_0.1.1_x64-setup.exe` |

> [!CAUTION]
> Téléchargez l’application uniquement depuis les [versions publiées sur GitHub](https://github.com/Hisakazu333/NekoLattice/releases). Les fichiers de la v0.1.1 ne sont pas signés. Comparez leur empreinte avec celle de `SHA256SUMS.txt` pour cette version.
> Le site `neko-drop[.]com` usurpe le nom du projet. N’exécutez pas les fichiers qu’il propose et ne contournez pas les alertes du système. Voir [#270](https://github.com/Hisakazu333/NekoLattice/issues/270).

## Envoyer un fichier

1. Ouvrez l’application et activez la réception sur les deux ordinateurs. Vérifiez le dossier de destination sur celui qui recevra le fichier.
2. Sélectionnez l’autre ordinateur et demandez l’appairage. Acceptez uniquement si les deux écrans affichent le même code.
3. Déposez le fichier sur le nom du destinataire dans la barre latérale. Sur l’autre ordinateur, vérifiez le nom et la taille du fichier, puis acceptez le transfert.

L’autre ordinateur n’apparaît pas ? Copiez le code de connexion dans ses réglages et collez-le sur l’ordinateur qui envoie le fichier. Cet envoi ponctuel n’appaire pas les appareils.

Sur des réseaux différents, activez la réception interréseaux côté destinataire et transmettez le code en privé. Si vous utilisez un relais public n0, il ne transmet que des données chiffrées, mais voit les adresses IP et les horaires des connexions.

## Version de développement

![Envoi depuis Work Mac vers Studio PC](docs/assets/desktop/fr.png)

Dans cet exemple, Studio PC a aussi partagé le dossier `Design`. Pour un simple envoi, vous n’avez aucun dossier à partager.

L’[espace de travail distant](docs/dev/REMOTE_WORKSPACE.md) est expérimental et limité au réseau local. L’hôte choisit le dossier et autorise chaque appareil séparément. Par défaut, l’accès se limite à la lecture et prend fin quand l’hôte quitte l’application. Le terminal isolé nécessite une autorisation distincte.

Installez Rust stable, Node.js 22 LTS et les [prérequis de Tauri 2](https://v2.tauri.app/start/prerequisites/). Depuis la racine du dépôt, exécutez les commandes suivantes.

```sh
npm ci
npm run tauri dev
```

Pour [signaler un problème](https://github.com/Hisakazu333/NekoLattice/issues/new/choose), précisez le système, la version de l’application et les étapes pour le reproduire. Signalez les failles [en privé](SECURITY.md). Envoyez vos pull requests vers `develop`.

[Documentation](docs/README.md) · [Fonctionnalités](docs/product/STATUS.md) · [Apache-2.0](LICENSE) · [Licences tierces](THIRD_PARTY_NOTICES.md)
