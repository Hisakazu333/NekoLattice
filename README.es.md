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

**Infraestructura open source de comunicación entre dispositivos y computación distribuida personal, para personas y agentes de IA.**

Transfiere archivos, carpetas, texto y paquetes estructurados directamente entre macOS y Windows, o concede a dispositivos emparejados acceso delimitado a un espacio de trabajo remoto y una terminal aislada. Descubre equipos en la LAN automáticamente; entre redes distintas usa conexión directa iroh / QUIC o relé público opcional, sin nube.

NekoLattice es la aplicación de escritorio independiente de **NekoLattice Core / Protocol**, la base común prevista para **NekoPapa** (agente de IA de escritorio) y **NekoBuddy** (móvil). Comparten identidad de dispositivo, sesiones cifradas, transporte y contratos de operación en lugar de crear pilas separadas.

> Antes NekoDrop / NekoLink. Los formatos de red, identidades de dispositivo y ajustes locales siguen siendo compatibles. Consulta la [migración de marca](docs/dev/BRAND_MIGRATION.en.md).

> [!CAUTION]
> **Aviso de seguridad (2026-12-08):** `neko-drop[.]com` y cualquier otro sitio de descargas de terceros no son canales oficiales ([Issue #270](https://github.com/Hisakazu333/NekoLattice/issues/270) · [Aviso de seguridad](https://www.cuyitech.com/security/#adv-20261208)). No descargues ni ejecutes instaladores de sitios no oficiales, ni omitas SmartScreen o concedas permisos de administrador. Descarga solo desde el [sitio oficial (www.cuyitech.com/nekolattice/#download)](https://www.cuyitech.com/nekolattice/#download) o [GitHub Releases](https://github.com/Hisakazu333/NekoLattice/releases) y verifica los hashes SHA-256 / `SHA256SUMS.txt`. Si ya ejecutaste un instalador sospechoso, deja de usarlo, desconecta la red e inspecciona el equipo.

---

![Work Mac con Studio PC seleccionado para el envío](docs/assets/desktop/es.png)

*Dispositivos de ejemplo. `Design` es una carpeta compartida por Studio PC; para enviar archivos normales no hace falta compartir carpetas.*

## Qué ofrece hoy

Consulta [STATUS.md](docs/product/STATUS.en.md) para ver el alcance completo y los límites conocidos.

| Área | Estado | Detalles |
| --- | --- | --- |
| **Archivos, carpetas y texto** | Disponible | Arrastrar y soltar, `⌘N`/`Ctrl+N` para nota + adjuntos, panel de recepción entre páginas, verificación SHA-256, reanudación, cola persistente y límite de velocidad |
| **LAN y entre redes** | Disponible | Descubrimiento mDNS, códigos de recepción e `IP:puerto`; la recepción entre redes viene desactivada por defecto y admite iroh / QUIC directo o relés públicos n0 opcionales |
| **Identidad y cifrado** | Disponible | Identidad Ed25519 persistente, emparejamiento con código corto, sesiones autenticadas X25519 + HKDF-SHA256 y tramas cifradas por bloque (el modo plano heredado requiere aprobación manual) |
| **Espacio de trabajo remoto** | Experimental (LAN) | El anfitrión elige una carpeta y autoriza cada dispositivo; solo lectura por defecto hasta cerrar la app; explorar, editar, copias reanudables y registro de acceso; la terminal aislada requiere aprobación aparte y Docker local ([guía](docs/dev/REMOTE_WORKSPACE.en.md)) |
| **Bundles y Local Bridge** | Parcial | Paquetes estructurados (`session`, `skill`, `workspace`, `agent_profile`, `config_snapshot`) con staging, políticas de conflicto y reversión verificada; `POST /bridge/request` solo en loopback con permisos confirmados ([Bundle](docs/dev/BUNDLE_SPEC.en.md) · [Adapter](docs/dev/ADAPTER_SPEC.en.md)) |
| **CLI sin interfaz** | Disponible | `plan`, `send`, `receive`, `receive-iroh` y `text` mediante `nekolattice-sidecar` |
| **NekoPapa / NekoBuddy / MCP** | Planificado | Delegación de tareas de agentes entre dispositivos, continuidad móvil, servidor MCP local open source y tejido de computación personal ([Visión](docs/product/VISION.en.md) · [Hoja de ruta](docs/product/ROADMAP.en.md)) |

## Arquitectura

NekoLattice Core define contratos de comunicación y seguridad neutrales, sin ligarse a ningún modelo, framework de agentes ni base de datos privada.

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

*Las líneas continuas están implementadas; las discontinuas están planificadas. El espacio de trabajo remoto actualmente solo usa TCP en LAN.*

* **Escritorio**: Tauri 2, React 19, TypeScript, Vite (`apps/desktop`)
* **Crates Rust**: `nekolattice-core`, `nekolattice-protocol`, `nekolattice-network`, `nekolattice-service`, `nekolattice-storage`, `nekolattice-sidecar`. Consulta [Arquitectura](docs/dev/ARCHITECTURE.md) y [Mapa de código](docs/dev/MODULES.md).

## Descarga e instalación

* **Canales oficiales**: El [sitio oficial de Cuyi Technology (www.cuyitech.com/nekolattice/#download)](https://www.cuyitech.com/nekolattice/#download) es el canal oficial de distribución de NekoLattice (distribución y mantenimiento por Beijing Cuyi Technology Co., Ltd., con enlaces directos a los instaladores oficiales y sumas SHA-256); este repositorio de GitHub aloja el código abierto, el desarrollo comunitario y [GitHub Releases](https://github.com/Hisakazu333/NekoLattice/releases).
* **Plataformas**: macOS (DMG Apple Silicon / Intel), Windows 10 / 11 x64 (instalador NSIS); CLI para Linux compilable desde el código fuente. No es interoperable de forma nativa con AirDrop, Quick Share ni LocalSend; ambos equipos necesitan un cliente compatible.
* **Última versión**: [Página oficial de descarga (v0.2.0)](https://www.cuyitech.com/nekolattice/#download) · [GitHub Releases (v0.2.0)](https://github.com/Hisakazu333/NekoLattice/releases/tag/v0.2.0) · [Guía de transferencia (EN)](docs/guides/transfer.en.md). Si actualizas desde NekoDrop v0.1.1, lee las [notas de actualización v0.2.0](docs/release-notes/v0.2.0.md#upgrading-from-nekodrop) (v0.1.1 no comprueba actualizaciones automáticamente).
* **Verificar descarga**: Los instaladores aún no tienen firma. Comprueba el hash frente a la página oficial de descarga y [`SHA256SUMS.txt`](https://github.com/Hisakazu333/NekoLattice/releases/download/v0.2.0/SHA256SUMS.txt) antes de instalar (`shasum -a 256 <archivo>` en macOS; `Get-FileHash <archivo> -Algorithm SHA256` en PowerShell de Windows).

**Límites de red y privacidad**: La recepción entre redes viene desactivada por defecto. Los relés públicos n0 solo reenvían texto cifrado, pero pueden ver direcciones IP y horas de conexión; un emisor v0.1.1 puede contactar con n0 incluso si el receptor elige modo directo. El almacenamiento de claves privadas en el llavero del sistema, la rotación de claves y las versiones firmadas siguen planificados ([modelo de seguridad](docs/dev/SECURITY.md)).

## Desarrollo y documentación

```bash
npm ci
npm run build
cargo test --workspace
npm run tauri dev
```

CLI sin interfaz: `cargo run -p nekolattice-sidecar -- --help` (`receive-iroh` omite la confirmación de emparejamiento; úsalo solo en entornos controlados). Empaquetado: `./scripts/package-desktop.sh --dmg` (macOS), `npm run package:windows -- -Bundles nsis` (Windows).

* **Guías y lanzamientos**: [Transferencia (EN)](docs/guides/transfer.en.md) · [Bundles](docs/guides/bundles.en.md) · [Espacio de trabajo remoto](docs/dev/REMOTE_WORKSPACE.en.md) · [Cambios](CHANGELOG.md) · [Migración](docs/dev/BRAND_MIGRATION.en.md)
* **Producto y planes**: [Estado](docs/product/STATUS.en.md) · [Producto](docs/product/PRODUCT.en.md) · [Hoja de ruta](docs/product/ROADMAP.en.md) · [Visión](docs/product/VISION.en.md)
* **Ingeniería**: [Desarrollo](docs/dev/DEVELOPMENT.en.md) · [Arquitectura](docs/dev/ARCHITECTURE.md) · [Módulos](docs/dev/MODULES.md) · [Protocolo](docs/dev/PROTOCOL.md) · [Seguridad](docs/dev/SECURITY.md) · [Matriz de pruebas](docs/testing/LARGE_FILE_TRANSFER_MATRIX.md) · [Índice completo](docs/README.en.md)

## Contribución y licencia

Se agradecen issues, forks y pull requests. Comenta primero los cambios de diseño grandes en un issue; crea una rama desde `develop` en upstream y abre el PR hacia `develop` ([CONTRIBUTING.md](CONTRIBUTING.md) · [AGENTS.md](AGENTS.md)). Elimina códigos, claves y rutas personales de los registros públicos; informa vulnerabilidades no divulgadas en privado vía [SECURITY.md](SECURITY.md).

La participación es voluntaria y no remunerada. **Solo el propietario del repositorio ([@Hisakazu333](https://github.com/Hisakazu333)) puede fusionar PRs en upstream, gestionar permisos o publicar versiones** ([GOVERNANCE.md](GOVERNANCE.md)).

Licenciado bajo [Apache License 2.0](LICENSE); consulta [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) para componentes de terceros. Beijing Cuyi Technology Co., Ltd. ([www.cuyitech.com/nekolattice/](https://www.cuyitech.com/nekolattice/)) proporciona la distribución oficial y el mantenimiento preservando la atribución de los colaboradores de la comunidad. NekoLattice no tiene relación con sitios de descarga no autorizados. NekoPapa y NekoBuddy tienen sus propias licencias y políticas de publicación.

[![Star History Chart](https://api.star-history.com/svg?repos=Hisakazu333/NekoLattice&type=Date)](https://star-history.com/#Hisakazu333/NekoLattice&Date)
