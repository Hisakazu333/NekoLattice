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

**Открытая инфраструктура межустройственной связи и персональных распределённых вычислений для людей и ИИ-агентов.**

Передавайте файлы, папки, текст и структурированные бандлы напрямую между macOS и Windows или предоставляйте сопряжённым устройствам ограниченный доступ к удалённому рабочему пространству и изолированному терминалу. Устройства в локальной сети обнаруживаются автоматически; между сетями доступны прямое соединение iroh / QUIC или публичный ретранслятор, без облачного диска.

NekoLattice — автономное настольное приложение на базе **NekoLattice Core / Protocol**, общей основы для **NekoPapa** (настольного ИИ-агента) и **NekoBuddy** (мобильного приложения). Продукты делят идентификацию устройств, шифрованные сессии, транспорт и контракты операций вместо отдельных стеков.

> Ранее назывался NekoDrop / NekoLink. Протокол, идентификаторы устройств и локальные настройки сохраняют совместимость. Подробнее: [миграция бренда](docs/dev/BRAND_MIGRATION.en.md).

> [!CAUTION]
> **Предупреждение о безопасности (2026-12-08):** `neko-drop[.]com` и любые другие сторонние сайты загрузки не являются официальными каналами распространения ([Issue #270](https://github.com/Hisakazu333/NekoLattice/issues/270) · [Уведомление о безопасности](https://www.cuyitech.com/security/#adv-20261208)). Не скачивайте и не запускайте установщики с неофициальных сайтов, не обходите SmartScreen и не выдавайте права администратора. Скачивайте сборки только с [официального сайта (www.cuyitech.com/nekolattice/#download)](https://www.cuyitech.com/nekolattice/#download) или из [GitHub Releases](https://github.com/Hisakazu333/NekoLattice/releases) и проверяйте SHA-256 / `SHA256SUMS.txt`. Если подозрительный файл уже запускался, прекратите работу, отключите сеть и проверьте устройство.

---

![На компьютере Work Mac выбран получатель Studio PC](docs/assets/desktop/ru.png)

*Показаны демонстрационные устройства. `Design` — папка, отдельно разрешённая Studio PC; для обычной передачи файлов общий доступ открывать не нужно.*

## Текущие возможности

Полный объём функций и ограничения описаны в [STATUS.md](docs/product/STATUS.en.md).

| Область | Статус | Подробности |
| --- | --- | --- |
| **Файлы, папки и текст** | Доступно | Перетаскивание, `⌘N`/`Ctrl+N` для заметки и вложений, панель приёма поверх разделов, проверка SHA-256, докачка по смещению, сохраняемая очередь и ограничение скорости |
| **LAN и межсетевая связь** | Доступно | Поиск по mDNS, коды приёма и `IP:порт`; межсетевой приём выключен по умолчанию и поддерживает прямое соединение iroh / QUIC или публичные ретрансляторы n0 |
| **Идентичность и шифрование** | Доступно | Постоянный ключ Ed25519, сопряжение по короткому коду, аутентифицированные сессии X25519 + HKDF-SHA256 и поблочное шифрование файлов (устаревший открытый режим — только с ручным подтверждением) |
| **Удалённое рабочее пространство** | Экспериментально (LAN) | Хост выбирает папку и выдаёт доступ по устройствам; по умолчанию только чтение до выхода; просмотр, правка, возобновляемое копирование и журнал доступа; изолированный терминал требует отдельного одобрения и локального Docker ([руководство](docs/dev/REMOTE_WORKSPACE.en.md)) |
| **Бандлы и Local Bridge** | Частично | Структурированные пакеты (`session`, `skill`, `workspace`, `agent_profile`, `config_snapshot`) со staging, политиками конфликтов и проверенным откатом; `POST /bridge/request` только на loopback с подтверждёнными правами ([Bundle](docs/dev/BUNDLE_SPEC.en.md) · [Adapter](docs/dev/ADAPTER_SPEC.en.md)) |
| **CLI без интерфейса** | Доступно | `plan`, `send`, `receive`, `receive-iroh` и `text` через `nekolattice-sidecar` |
| **NekoPapa / NekoBuddy / MCP** | В планах | Делегирование агентских задач между устройствами, продолжение с мобильного, локальный открытый MCP-сервер и персональная вычислительная среда ([Видение](docs/product/VISION.en.md) · [Дорожная карта](docs/product/ROADMAP.en.md)) |

## Архитектура

NekoLattice Core задаёт прикладные контракты связи и безопасности без привязки к конкретной модели, агентскому фреймворку или приватной базе данных.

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

*Сплошные линии реализованы, пунктирные запланированы. Удалённое рабочее пространство сейчас работает только через LAN TCP.*

* **Desktop**: Tauri 2, React 19, TypeScript, Vite (`apps/desktop`)
* **Крейты Rust**: `nekolattice-core`, `nekolattice-protocol`, `nekolattice-network`, `nekolattice-service`, `nekolattice-storage`, `nekolattice-sidecar`. См. [Архитектура](docs/dev/ARCHITECTURE.md) и [Карта кода](docs/dev/MODULES.md).

## Загрузка и установка

* **Официальные каналы**: [Официальный сайт Cuyi Technology (www.cuyitech.com/nekolattice/#download)](https://www.cuyitech.com/nekolattice/#download) является официальным каналом распространения NekoLattice (официальное распространение и поддержка от Beijing Cuyi Technology Co., Ltd., прямые ссылки на установщики и контрольные суммы SHA-256); данный репозиторий GitHub отвечает за открытый исходный код, разработку сообщества и [GitHub Releases](https://github.com/Hisakazu333/NekoLattice/releases).
* **Платформы**: macOS (DMG для Apple Silicon / Intel), Windows 10 / 11 x64 (установщик NSIS); CLI для Linux собирается из исходников. Не совместимо напрямую с AirDrop, Quick Share или LocalSend — обеим сторонам нужен совместимый клиент.
* **Последняя версия**: [Официальная страница загрузки (v0.2.0)](https://www.cuyitech.com/nekolattice/#download) · [GitHub Releases (v0.2.0)](https://github.com/Hisakazu333/NekoLattice/releases/tag/v0.2.0) · [Руководство по передаче (EN)](docs/guides/transfer.en.md). При обновлении с NekoDrop v0.1.1 сначала прочтите [инструкцию обновления до v0.2.0](docs/release-notes/v0.2.0.md#upgrading-from-nekodrop) (v0.1.1 не проверяет обновления автоматически).
* **Проверка загрузки**: Установщики пока не подписаны. Перед установкой сверьте хэш с официальной страницей загрузки и [`SHA256SUMS.txt`](https://github.com/Hisakazu333/NekoLattice/releases/download/v0.2.0/SHA256SUMS.txt) (macOS: `shasum -a 256 <файл>`, Windows PowerShell: `Get-FileHash <файл> -Algorithm SHA256`).

**Сетевые и приватные границы**: Межсетевой приём выключен по умолчанию. Публичные ретрансляторы n0 пересылают только шифротекст, но видят IP-адреса и время подключений; отправитель v0.1.1 может обращаться к n0 даже при выборе прямого режима получателем. Хранение ключей в системном хранилище ОС, ротация ключей и подпись релизов ещё в планах ([модель безопасности](docs/dev/SECURITY.md)).

## Разработка и документация

```bash
npm ci
npm run build
cargo test --workspace
npm run tauri dev
```

CLI без интерфейса: `cargo run -p nekolattice-sidecar -- --help` (`receive-iroh` пропускает подтверждение сопряжения; используйте только в контролируемой среде). Сборка пакетов: `./scripts/package-desktop.sh --dmg` (macOS), `npm run package:windows -- -Bundles nsis` (Windows).

* **Руководства и релизы**: [Передача (EN)](docs/guides/transfer.en.md) · [Бандлы](docs/guides/bundles.en.md) · [Удалённое пространство](docs/dev/REMOTE_WORKSPACE.en.md) · [История изменений](CHANGELOG.md) · [Миграция бренда](docs/dev/BRAND_MIGRATION.en.md)
* **Продукт и планы**: [Статус](docs/product/STATUS.en.md) · [Продукт](docs/product/PRODUCT.en.md) · [Дорожная карта](docs/product/ROADMAP.en.md) · [Видение](docs/product/VISION.en.md)
* **Разработка**: [Руководство разработчика](docs/dev/DEVELOPMENT.en.md) · [Архитектура](docs/dev/ARCHITECTURE.md) · [Модули](docs/dev/MODULES.md) · [Протокол](docs/dev/PROTOCOL.md) · [Безопасность](docs/dev/SECURITY.md) · [Матрица тестов](docs/testing/LARGE_FILE_TRANSFER_MATRIX.md) · [Полный указатель](docs/README.en.md)

## Участие и лицензия

Приветствуются issues, форки и pull requests. Крупные изменения обсуждайте сначала в issue; создавайте ветку от upstream `develop` и направляйте PR в `develop` ([CONTRIBUTING.md](CONTRIBUTING.md) · [AGENTS.md](AGENTS.md)). Удаляйте коды, ключи и личные пути из публичных логов; о нераскрытых уязвимостях сообщайте приватно по [SECURITY.md](SECURITY.md).

Участие добровольное и безвозмездное. **Только владелец репозитория ([@Hisakazu333](https://github.com/Hisakazu333)) вправе принимать PR в upstream, управлять правами и публиковать релизы** ([GOVERNANCE.md](GOVERNANCE.md)).

Лицензия [Apache License 2.0](LICENSE); сторонние компоненты указаны в [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Официальное распространение и поддержку обеспечивает Beijing Cuyi Technology Co., Ltd. ([www.cuyitech.com/nekolattice/](https://www.cuyitech.com/nekolattice/)) с сохранением авторства всех участников сообщества. NekoLattice не связан с неофициальными сайтами загрузки. У NekoPapa и NekoBuddy отдельные лицензии и правила релизов.

[![Star History Chart](https://api.star-history.com/svg?repos=Hisakazu333/NekoLattice&type=Date)](https://star-history.com/#Hisakazu333/NekoLattice&Date)
