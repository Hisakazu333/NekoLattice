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

**사람과 AI 에이전트를 위한 오픈소스 크로스 디바이스 통신 및 개인 분산 컴퓨팅 인프라.**

macOS와 Windows 사이에서 파일, 폴더, 텍스트, 구조화된 번들을 직접 주고받고, 페어링된 기기에 권한을 지정해 원격 워크스페이스와 격리 터미널을 열 수 있습니다. LAN 기기는 자동 탐색하며, 네트워크를 넘나드는 전송은 클라우드 없이 iroh / QUIC 직접 연결 또는 선택적 공개 릴레이를 사용합니다.

NekoLattice는 **NekoLattice Core / Protocol**의 독립 데스크톱 구현이며, 향후 **NekoPapa**(데스크톱 AI 에이전트)와 **NekoBuddy**(모바일)가 기기 신원·암호화 세션·전송·작업 계약을 공유하는 기반입니다.

> 이전 이름인 NekoDrop / NekoLink에서 변경되었습니다. 기존 와이어 형식, 기기 ID, 로컬 설정은 그대로 호환됩니다([브랜드 마이그레이션](docs/dev/BRAND_MIGRATION.en.md)).

> [!CAUTION]
> **보안 공지 (2026-12-08):** `neko-drop[.]com`을 비롯한 비공식 제3자 다운로드 사이트는 공식 배포 채널이 아닙니다([Issue #270](https://github.com/Hisakazu333/NekoLattice/issues/270) · [보안 공지](https://www.cuyitech.com/security/#adv-20261208)). 비공식 사이트의 설치 파일을 실행하거나 SmartScreen 우회·관리자 권한 부여를 하지 마세요. 공식 설치 파일은 [공식 웹사이트(www.cuyitech.com/nekolattice/#download)](https://www.cuyitech.com/nekolattice/#download) 또는 [GitHub Releases](https://github.com/Hisakazu333/NekoLattice/releases)에서만 다운로드하고 SHA-256 / `SHA256SUMS.txt`로 검증하세요. 의심스러운 설치 파일을 이미 실행했다면 사용을 중단하고 네트워크를 분리한 뒤 기기를 점검하세요.

---

![Work Mac에서 Studio PC로 파일을 보내는 화면](docs/assets/desktop/ko.png)

*예시 기기 화면입니다. `Design`은 Studio PC가 별도로 허용한 공유 폴더이며, 일반 파일 전송에는 폴더 공유가 필요하지 않습니다.*

## 현재 기능

전체 범위와 제한 사항은 [STATUS.md](docs/product/STATUS.en.md)를 참고하세요.

| 영역 | 상태 | 설명 |
| --- | --- | --- |
| **파일, 폴더 및 텍스트** | 사용 가능 | 드래그 앤 드롭, `⌘N`/`Ctrl+N` 메모+첨부 동시 전송, 페이지 이동 중에도 쓰는 수신 패널, SHA-256 검증, 이어받기, 영속 큐, 속도 제한 |
| **LAN 및 크로스 네트워크** | 사용 가능 | mDNS 자동 탐색, 수신 코드 및 `IP:포트`; 크로스 네트워크 수신은 기본 꺼짐이며 iroh / QUIC 직접 연결 또는 선택적 n0 공개 릴레이 지원 |
| **신원 및 암호화** | 사용 가능 | 영구 Ed25519 키, 짧은 코드 페어링, X25519 + HKDF-SHA256 인증 암호화 세션 및 블록 단위 암호화(레거시 평문은 일반 파일 수동 승인만 허용) |
| **원격 워크스페이스** | 실험적 (LAN) | 호스트가 폴더를 선택해 기기별로 권한 부여(기본 읽기 전용, 종료 시 만료); 탐색·편집·이어받기 복사·접근 기록; 격리 터미널은 별도 승인과 로컬 Docker 필요([가이드](docs/dev/REMOTE_WORKSPACE.en.md)) |
| **번들 및 Local Bridge** | 일부 지원 | 구조화 패키지(`session`, `skill`, `workspace`, `agent_profile`, `config_snapshot`) 스테이징·충돌 정책·검증 롤백; loopback 전용 `POST /bridge/request`로 로컬 앱 범위 승인 연동([Bundle 규격](docs/dev/BUNDLE_SPEC.en.md) · [Adapter 규격](docs/dev/ADAPTER_SPEC.en.md)) |
| **헤드리스 CLI** | 사용 가능 | `nekolattice-sidecar`를 통한 `plan`, `send`, `receive`, `receive-iroh`, `text` |
| **NekoPapa / NekoBuddy / MCP** | 계획됨 | 기기 간 에이전트 작업 위임, 모바일 이어받기, 로컬 오픈소스 MCP 서버, 개인 분산 컴퓨팅([비전](docs/product/VISION.en.md) · [로드맵](docs/product/ROADMAP.en.md)) |

## 아키텍처

NekoLattice Core는 특정 모델, 에이전트 프레임워크 또는 사설 데이터베이스에 종속되지 않는 통신·보안 계약을 정의합니다.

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

*실선은 구현된 경로, 점선은 계획입니다. 원격 워크스페이스는 현재 LAN TCP만 사용합니다.*

* **데스크톱**: Tauri 2, React 19, TypeScript, Vite (`apps/desktop`)
* **Rust 크레이트**: `nekolattice-core`, `nekolattice-protocol`, `nekolattice-network`, `nekolattice-service`, `nekolattice-storage`, `nekolattice-sidecar`. 자세한 내용은 [아키텍처](docs/dev/ARCHITECTURE.md)와 [코드 맵](docs/dev/MODULES.md)을 참고하세요.

## 다운로드 및 설치

* **공식 채널**: [Cuyi Technology 공식 웹사이트(www.cuyitech.com/nekolattice/#download)](https://www.cuyitech.com/nekolattice/#download)가 NekoLattice의 공식 배포 채널이며(Beijing Cuyi Technology Co., Ltd. 공식 배포·유지보수, 공식 설치 파일 직접 링크 및 SHA-256 제공), 본 GitHub 저장소에서 오픈소스 코드, 커뮤니티 개발 및 [GitHub Releases](https://github.com/Hisakazu333/NekoLattice/releases) 릴리스를 관리합니다.
* **지원 플랫폼**: macOS(Apple Silicon / Intel DMG), Windows 10 / 11 x64(NSIS 설치 파일). Linux는 소스에서 헤드리스 CLI를 빌드할 수 있습니다. AirDrop / Quick Share / LocalSend 네이티브 호환 앱이 아니므로 양쪽 기기에 호환 클라이언트가 필요합니다.
* **최신 버전**: [공식 다운로드 페이지(v0.2.0)](https://www.cuyitech.com/nekolattice/#download) · [GitHub Releases(v0.2.0)](https://github.com/Hisakazu333/NekoLattice/releases/tag/v0.2.0) · [전송 가이드(영어)](docs/guides/transfer.en.md). NekoDrop v0.1.1에서 업그레이드할 때는 [v0.2.0 업그레이드 안내](docs/release-notes/v0.2.0.md#upgrading-from-nekodrop)를 먼저 확인하세요(v0.1.1은 자동 업데이트 확인을 지원하지 않습니다).
* **설치 파일 검증**: 현재 설치 파일에는 서명이 없습니다. 설치 전 공식 다운로드 페이지 및 같은 릴리스의 [`SHA256SUMS.txt`](https://github.com/Hisakazu333/NekoLattice/releases/download/v0.2.0/SHA256SUMS.txt)와 해시를 비교하세요(macOS: `shasum -a 256 <file>`, Windows PowerShell: `Get-FileHash <file> -Algorithm SHA256`).

**프라이버시 및 네트워크 한계**: 크로스 네트워크 수신은 기본 비활성화입니다. n0 공개 릴레이는 암호문만 전달하지만 IP 주소와 연결 시각 같은 메타데이터를 볼 수 있습니다. v0.1.1 송신자는 수신자가 직접 연결을 선택해도 n0에 연결할 수 있습니다. OS 키체인/자격 증명 저장소 연동, 키 교체, 서명된 릴리스는 계획 중입니다([보안 모델](docs/dev/SECURITY.md)).

## 개발 및 문서

```bash
npm ci
npm run build
cargo test --workspace
npm run tauri dev
```

헤드리스 CLI: `cargo run -p nekolattice-sidecar -- --help`(`receive-iroh`는 페어링 확인을 건너뛰므로 통제된 환경에서만 사용). 패키징: macOS `./scripts/package-desktop.sh --dmg`, Windows `npm run package:windows -- -Bundles nsis`.

* **가이드 및 릴리스**: [전송 가이드](docs/guides/transfer.en.md) · [번들](docs/guides/bundles.en.md) · [원격 워크스페이스](docs/dev/REMOTE_WORKSPACE.en.md) · [변경 기록](CHANGELOG.md) · [브랜드 마이그레이션](docs/dev/BRAND_MIGRATION.en.md)
* **제품 및 계획**: [현재 상태](docs/product/STATUS.en.md) · [제품 정의](docs/product/PRODUCT.en.md) · [로드맵](docs/product/ROADMAP.en.md) · [비전](docs/product/VISION.en.md)
* **엔지니어링**: [개발 가이드](docs/dev/DEVELOPMENT.en.md) · [아키텍처](docs/dev/ARCHITECTURE.md) · [코드 맵](docs/dev/MODULES.md) · [프로토콜](docs/dev/PROTOCOL.md) · [보안 모델](docs/dev/SECURITY.md) · [테스트 매트릭스](docs/testing/LARGE_FILE_TRANSFER_MATRIX.md) · [전체 문서 색인](docs/README.en.md)

## 기여 및 라이선스

이슈, 포크, PR을 환영합니다. 큰 설계 변경은 먼저 이슈로 논의하세요. 포크 후 업스트림 `develop`에서 브랜치를 만들어 `develop`으로 PR을 보냅니다([CONTRIBUTING.md](CONTRIBUTING.md) · [AGENTS.md](AGENTS.md)). 공개 로그에서는 수신 코드, 개인키, 개인 경로를 제거하고, 미공개 취약점은 [SECURITY.md](SECURITY.md)를 통해 비공개로 제보하세요.

참여는 자발적 무보수 오픈소스 협업입니다. **업스트림 PR 병합, 권한 관리, 공식 릴리스는 저장소 소유자([@Hisakazu333](https://github.com/Hisakazu333))만 수행합니다**([GOVERNANCE.md](GOVERNANCE.md)).

[Apache License 2.0](LICENSE)으로 배포되며 서드파티 고지는 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)에 있습니다. 공식 배포 및 유지보수 지원은 Beijing Cuyi Technology Co., Ltd.([www.cuyitech.com/nekolattice/](https://www.cuyitech.com/nekolattice/))에서 제공하며 커뮤니티 기여자 표기를 보존합니다. NekoLattice는 비공식 다운로드 사이트와 무관하며, NekoPapa와 NekoBuddy는 별도의 라이선스와 배포 정책을 따릅니다.

[![Star History Chart](https://api.star-history.com/svg?repos=Hisakazu333/NekoLattice&type=Date)](https://star-history.com/#Hisakazu333/NekoLattice&Date)
