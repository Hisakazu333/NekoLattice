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

**Infraestrutura open source de comunicação entre dispositivos e computação distribuída pessoal, para pessoas e agentes de IA.**

Transfira arquivos, pastas, texto e pacotes estruturados diretamente entre macOS e Windows, ou conceda a dispositivos pareados acesso controlado a um workspace remoto e um terminal isolado. Descoberta automática na rede local; entre redes diferentes, suporta conexão direta iroh / QUIC ou relay público opcional, sem nuvem.

NekoLattice é o app desktop independente do **NekoLattice Core / Protocol**, base compartilhada planejada para o **NekoPapa** (agente de IA para desktop) e o **NekoBuddy** (mobile). Os produtos compartilham identidade de dispositivo, sessões criptografadas, transporte e contratos de operação em vez de manter pilhas separadas.

> Anteriormente NekoDrop / NekoLink. Formatos de rede, identidades de dispositivo e configurações locais continuam compatíveis. Veja a [migração de marca](docs/dev/BRAND_MIGRATION.en.md).

> [!CAUTION]
> **Aviso de segurança (2026-12-08):** `neko-drop[.]com` e quaisquer outros sites de download de terceiros não são canais oficiais ([Issue #270](https://github.com/Hisakazu333/NekoLattice/issues/270) · [Aviso de segurança](https://www.cuyitech.com/security/#adv-20261208)). Não baixe nem execute instaladores de sites não oficiais, não ignore o SmartScreen nem conceda privilégios de administrador. Baixe apenas pelo [site oficial (www.cuyitech.com/nekolattice/#download)](https://www.cuyitech.com/nekolattice/#download) ou pelo [GitHub Releases](https://github.com/Hisakazu333/NekoLattice/releases) e confira os hashes SHA-256 / `SHA256SUMS.txt`. Se você já executou um instalador suspeito, pare de usá-lo, desconecte a rede e investigue o dispositivo.

---

![Work Mac com o Studio PC selecionado para receber arquivos](docs/assets/desktop/pt-BR.png)

*Dispositivos de exemplo. `Design` é uma pasta autorizada pelo Studio PC; transferências comuns de arquivos não exigem compartilhar pastas.*

## O que faz hoje

Veja [STATUS.md](docs/product/STATUS.en.md) para o escopo completo e limites conhecidos.

| Área | Status | Detalhes |
| --- | --- | --- |
| **Arquivos, pastas e texto** | Disponível | Arrastar e soltar, `⌘N`/`Ctrl+N` para nota + anexos, painel de recebimento em qualquer página, verificação SHA-256, retomada por offset, fila persistente e limite de taxa |
| **LAN e entre redes** | Disponível | Descoberta mDNS, códigos de recebimento e `IP:porta`; recebimento entre redes vem desativado por padrão e aceita iroh / QUIC direto ou relays públicos n0 opcionais |
| **Identidade e criptografia** | Disponível | Identidade Ed25519 persistente, pareamento por código curto, sessões autenticadas X25519 + HKDF-SHA256 e quadros criptografados por bloco (modo legado em texto plano exige aprovação manual) |
| **Workspace remoto** | Experimental (LAN) | O host escolhe uma pasta e autoriza por dispositivo; somente leitura por padrão até fechar o app; navegar, editar, cópias retomáveis e registro de acesso; terminal isolado exige aprovação separada e Docker local ([guia](docs/dev/REMOTE_WORKSPACE.en.md)) |
| **Bundles e Local Bridge** | Parcial | Pacotes estruturados (`session`, `skill`, `workspace`, `agent_profile`, `config_snapshot`) com staging, políticas de conflito e reversão verificada; `POST /bridge/request` apenas em loopback com permissões confirmadas ([Bundle](docs/dev/BUNDLE_SPEC.en.md) · [Adapter](docs/dev/ADAPTER_SPEC.en.md)) |
| **CLI sem interface** | Disponível | `plan`, `send`, `receive`, `receive-iroh` e `text` via `nekolattice-sidecar` |
| **NekoPapa / NekoBuddy / MCP** | Planejado | Delegação de tarefas de agentes entre dispositivos, continuidade mobile, servidor MCP local open source e malha de computação pessoal ([Visão](docs/product/VISION.en.md) · [Roadmap](docs/product/ROADMAP.en.md)) |

## Arquitetura

O NekoLattice Core define contratos neutros de comunicação e segurança, sem vínculo com nenhum modelo, framework de agente ou banco de dados privado.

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

*Linhas contínuas já estão implementadas; tracejadas são planejadas. O workspace remoto usa atualmente apenas TCP na LAN.*

* **Desktop**: Tauri 2, React 19, TypeScript, Vite (`apps/desktop`)
* **Crates Rust**: `nekolattice-core`, `nekolattice-protocol`, `nekolattice-network`, `nekolattice-service`, `nekolattice-storage`, `nekolattice-sidecar`. Veja [Arquitetura](docs/dev/ARCHITECTURE.md) e [Mapa de código](docs/dev/MODULES.md).

## Download e instalação

* **Canais oficiais**: O [site oficial da Cuyi Technology (www.cuyitech.com/nekolattice/#download)](https://www.cuyitech.com/nekolattice/#download) é o canal oficial de distribuição do NekoLattice (distribuição e manutenção pela Beijing Cuyi Technology Co., Ltd., com links diretos para os instaladores oficiais e somas SHA-256); este repositório GitHub abriga o código aberto, o desenvolvimento comunitário e o [GitHub Releases](https://github.com/Hisakazu333/NekoLattice/releases).
* **Plataformas**: macOS (DMG Apple Silicon / Intel), Windows 10 / 11 x64 (instalador NSIS); CLI Linux compilável a partir do código-fonte. Não é compatível nativamente com AirDrop, Quick Share ou LocalSend — os dois lados precisam de um cliente compatível.
* **Versão mais recente**: [Página oficial de download (v0.2.0)](https://www.cuyitech.com/nekolattice/#download) · [GitHub Releases (v0.2.0)](https://github.com/Hisakazu333/NekoLattice/releases/tag/v0.2.0) · [Guia de transferência (EN)](docs/guides/transfer.en.md). Atualizando do NekoDrop v0.1.1? Leia as [notas de atualização da v0.2.0](docs/release-notes/v0.2.0.md#upgrading-from-nekodrop) (a v0.1.1 não verifica atualizações automaticamente).
* **Verificar download**: Os instaladores ainda não têm assinatura. Confira o hash na página oficial de download e em [`SHA256SUMS.txt`](https://github.com/Hisakazu333/NekoLattice/releases/download/v0.2.0/SHA256SUMS.txt) antes de instalar (`shasum -a 256 <arquivo>` no macOS; `Get-FileHash <arquivo> -Algorithm SHA256` no PowerShell do Windows).

**Limites de rede e privacidade**: O recebimento entre redes vem desativado por padrão. Relays públicos n0 encaminham apenas texto cifrado, mas podem ver endereços IP e horários de conexão; um remetente v0.1.1 pode contatar o n0 mesmo quando o receptor escolhe o modo direto. Armazenamento de chaves privadas no chaveiro do sistema, rotação de chaves e lançamentos assinados continuam planejados ([modelo de segurança](docs/dev/SECURITY.md)).

## Desenvolvimento e documentação

```bash
npm ci
npm run build
cargo test --workspace
npm run tauri dev
```

CLI sem interface: `cargo run -p nekolattice-sidecar -- --help` (`receive-iroh` pula a confirmação de pareamento; use apenas em ambientes controlados). Empacotamento: `./scripts/package-desktop.sh --dmg` (macOS), `npm run package:windows -- -Bundles nsis` (Windows).

* **Guias e lançamentos**: [Transferência (EN)](docs/guides/transfer.en.md) · [Bundles](docs/guides/bundles.en.md) · [Workspace remoto](docs/dev/REMOTE_WORKSPACE.en.md) · [Changelog](CHANGELOG.md) · [Migração](docs/dev/BRAND_MIGRATION.en.md)
* **Produto e planos**: [Status](docs/product/STATUS.en.md) · [Produto](docs/product/PRODUCT.en.md) · [Roadmap](docs/product/ROADMAP.en.md) · [Visão](docs/product/VISION.en.md)
* **Engenharia**: [Desenvolvimento](docs/dev/DEVELOPMENT.en.md) · [Arquitetura](docs/dev/ARCHITECTURE.md) · [Módulos](docs/dev/MODULES.md) · [Protocolo](docs/dev/PROTOCOL.md) · [Segurança](docs/dev/SECURITY.md) · [Matriz de testes](docs/testing/LARGE_FILE_TRANSFER_MATRIX.md) · [Índice completo](docs/README.en.md)

## Contribuição e licença

Issues, forks e pull requests são bem-vindos. Discuta mudanças grandes de design primeiro em uma issue; crie uma branch a partir do `develop` upstream e abra o PR mirando `develop` ([CONTRIBUTING.md](CONTRIBUTING.md) · [AGENTS.md](AGENTS.md)). Remova códigos, chaves e caminhos pessoais dos logs públicos; reporte vulnerabilidades não divulgadas em privado via [SECURITY.md](SECURITY.md).

A participação é voluntária e não remunerada. **Apenas o proprietário do repositório ([@Hisakazu333](https://github.com/Hisakazu333)) pode fazer merge de PRs upstream, gerenciar permissões ou publicar releases** ([GOVERNANCE.md](GOVERNANCE.md)).

Licenciado sob [Apache License 2.0](LICENSE); veja [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) para componentes de terceiros. A distribuição oficial e o suporte de manutenção são fornecidos pela Beijing Cuyi Technology Co., Ltd. ([www.cuyitech.com/nekolattice/](https://www.cuyitech.com/nekolattice/)), preservando a atribuição dos colaboradores da comunidade. O NekoLattice não tem vínculo com sites de download não autorizados. NekoPapa e NekoBuddy possuem licenças e políticas de lançamento próprias.

[![Star History Chart](https://api.star-history.com/svg?repos=Hisakazu333/NekoLattice&type=Date)](https://star-history.com/#Hisakazu333/NekoLattice&Date)
