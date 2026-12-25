# NekoLattice

[English](README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [Русский](README.ru.md) · [Español](README.es.md) · [Português (Brasil)](README.pt-BR.md)

Mac과 Windows PC 사이에서 파일, 폴더, 텍스트를 주고받습니다. 두 컴퓨터가 같은 로컬 네트워크에 있으면 계정을 만들거나 클라우드에 파일을 올릴 필요가 없습니다.

[다운로드](https://github.com/Hisakazu333/NekoLattice/releases) · [사용 안내서(영어)](docs/guides/transfer.en.md) · [기여 방법](CONTRIBUTING.md)

## 설치

두 컴퓨터에 [v0.1.1](https://github.com/Hisakazu333/NekoLattice/releases/tag/v0.1.1)을 설치하세요. 이 버전의 이름은 **NekoDrop**이며 화면은 중국어 간체로 표시됩니다.

| 컴퓨터 | 설치 파일 |
| --- | --- |
| Apple Silicon Mac | `NekoDrop_0.1.1_aarch64.dmg` |
| Intel Mac | `NekoDrop_0.1.1_x64.dmg` |
| Windows 10 / 11 x64 | `NekoDrop_0.1.1_x64-setup.exe` |

> [!CAUTION]
> 이 저장소의 [GitHub Releases](https://github.com/Hisakazu333/NekoLattice/releases)에서만 다운로드하세요. v0.1.1 설치 파일에는 서명이 없습니다. 같은 버전의 `SHA256SUMS.txt`와 해시를 비교하세요.
> `neko-drop[.]com`은 사칭 사이트입니다. 이곳에서 받은 프로그램을 실행하거나 운영체제 경고를 무시하지 마세요. 자세한 내용은 [#270](https://github.com/Hisakazu333/NekoLattice/issues/270)을 참고하세요.

NekoDrop v0.1.1은 업데이트를 자동으로 확인하지 않습니다. NekoLattice로 전환하기 전에 [v0.2.0 업그레이드 안내](docs/release-notes/v0.2.0.md#upgrading-from-nekodrop)(영문)를 읽어 주세요.

## 파일 보내기

1. 두 컴퓨터를 같은 로컬 네트워크에 연결하세요. 받는 쪽에서 수신을 켜고 설정(设置)에서 LAN 연결 코드(局域网连接码)를 복사해 보내는 사람에게만 알려 주세요.
2. 보내는 쪽에서 **通过连接码发送**(코드로 보내기)를 누르고 코드를 붙여 넣은 다음 파일을 고르세요. v0.1.1은 이미 선택한 기기를 우선합니다. 보내기 버튼에 마우스를 올려 **通过连接码发送**이 표시될 때만 클릭하세요.
3. 받는 쪽에서 보낸 사람, 파일 이름과 크기를 확인하고 **接收**(받기)를 누르세요. 저장 폴더는 설정에서 확인할 수 있습니다.

연결 코드를 사용해도 두 컴퓨터가 자동으로 페어링되지는 않습니다. 이미 페어링했다면 사이드바의 상대 기기 이름 위에 파일을 끌어다 놓으세요.

서로 다른 네트워크에서는 받는 쪽에서 외부 네트워크 수신을 켜고 전용 코드를 사용하세요. 받는 쪽이 직접 연결을 선택해도 v0.1.1을 쓰는 발신 기기가 n0에 접속할 수 있습니다. 공개 릴레이는 암호화된 데이터만 전달하지만 IP 주소와 연결 시간을 볼 수 있습니다.

## 개발 버전 실행

![Work Mac에서 Studio PC로 파일을 보내는 화면](docs/assets/desktop/ko.png)

개발 버전의 예시 화면입니다. Studio PC가 `Design` 폴더에 별도로 접근을 허용했습니다. 일반 파일 전송에는 폴더를 공유할 필요가 없습니다.

[원격 작업 공간](docs/dev/REMOTE_WORKSPACE.md)은 LAN에서만 사용할 수 있는 실험 기능입니다. 공유하는 쪽이 폴더를 고르고 기기별로 권한을 부여합니다. 기본 권한은 읽기 전용이며 공유하는 쪽에서 앱을 종료하면 만료됩니다. 격리된 터미널은 별도 승인이 필요합니다.

Rust 안정 버전, Node.js 22 LTS와 [Tauri 2 필수 구성 요소](https://v2.tauri.app/start/prerequisites/)를 설치한 뒤 저장소 최상위 폴더에서 실행하세요.

```sh
npm ci
npm run tauri dev
```

[버그를 신고할 때](https://github.com/Hisakazu333/NekoLattice/issues/new/choose)는 운영체제, 앱 버전, 재현 방법을 적어 주세요. 보안 문제는 [비공개로 알려 주세요](SECURITY.md). PR은 `develop` 브랜치로 보냅니다.

[문서](docs/README.md) · [구현 현황](docs/product/STATUS.md) · [Apache-2.0](LICENSE) · [타사 라이선스](THIRD_PARTY_NOTICES.md)
