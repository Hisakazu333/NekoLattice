# NekoLattice

[English](README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [Русский](README.ru.md) · [Español](README.es.md) · [Português (Brasil)](README.pt-BR.md)

Transférez des fichiers, des dossiers et du texte entre Mac et PC Windows. Sur le même réseau local, les deux machines communiquent directement, sans compte ni stockage en ligne.

[Télécharger](https://github.com/Hisakazu333/NekoLattice/releases) · [Guide en anglais](docs/guides/transfer.en.md) · [Contribuer](CONTRIBUTING.md)

## Installation

Installez la [v0.1.1](https://github.com/Hisakazu333/NekoLattice/releases/tag/v0.1.1) sur les deux ordinateurs. Cette version porte le nom **NekoDrop** et son interface est en chinois simplifié.

| Ordinateur | Fichier à télécharger |
| --- | --- |
| Mac avec puce Apple | `NekoDrop_0.1.1_aarch64.dmg` |
| Mac Intel | `NekoDrop_0.1.1_x64.dmg` |
| Windows 10 ou 11, x64 | `NekoDrop_0.1.1_x64-setup.exe` |

> [!CAUTION]
> Téléchargez l’application uniquement depuis les [versions publiées sur GitHub](https://github.com/Hisakazu333/NekoLattice/releases). Les fichiers de la v0.1.1 ne sont pas signés. Comparez leur empreinte avec celle de `SHA256SUMS.txt` pour cette version.
> Le site `neko-drop[.]com` usurpe le nom du projet. N’exécutez pas les fichiers qu’il propose et ne contournez pas les alertes du système. Voir [#270](https://github.com/Hisakazu333/NekoLattice/issues/270).

NekoDrop v0.1.1 ne vérifie pas les mises à jour. Avant de passer à NekoLattice, consultez le [guide de migration vers la v0.2.0](docs/release-notes/v0.2.0.md#upgrading-from-nekodrop) (en anglais).

## Envoyer un fichier

1. Connectez les deux ordinateurs au même réseau local. Sur celui qui recevra le fichier, activez la réception et copiez le code de connexion locale (局域网连接码) dans les réglages (设置). Transmettez-le en privé.
2. Sur l’autre ordinateur, choisissez **通过连接码发送** (envoi par code), collez le code et sélectionnez un fichier. Dans la v0.1.1, un appareil sélectionné est prioritaire. Survolez le bouton d’envoi et ne cliquez que si l’infobulle indique **通过连接码发送**.
3. À la réception, vérifiez l’expéditeur, le nom du fichier et sa taille, puis cliquez sur **接收** (accepter). Le dossier de destination figure dans les réglages.

Le code n’appaire pas les ordinateurs. S’ils sont déjà appairés, faites glisser le fichier sur le nom de l’autre ordinateur dans la barre latérale.

Sur des réseaux différents, activez la réception interréseaux côté destinataire et utilisez le code correspondant. Même si le destinataire choisit le mode direct, la v0.1.1 de l’expéditeur peut contacter n0. Les relais publics ne transmettent que des données chiffrées, mais voient les adresses IP et les heures de connexion.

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
