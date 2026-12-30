# 从 NekoDrop 升级

[English](BRAND_MIGRATION.en.md)

NekoDrop 更名为 NekoLattice。NekoLink 现在称为 NekoLattice Core，对外协议称为 NekoLattice Protocol。[v0.1.1 的安装包](https://github.com/Hisakazu333/NekoLattice/releases/tag/v0.1.1) 保留了原来的文件名。

## 安装后检查什么

- **接收目录。** 默认位置改为主目录下的 `~/NekoLattice`。旧配置若仍指向以前的默认目录（`~/Downloads/NekoDrop` 或 `~/Downloads/NekoLattice`），新版会换过去，之后收到的文件存在新目录。自行选过的其他目录保持不变。旧目录和里面的文件不会移动，没传完的文件也不会接着旧目录里的续传。这个变化只涉及保存位置设置。找旧文件时也请检查原目录。
- **设备身份。** 配置目录仍叫 `NekoDrop`。先核对已配对设备和指纹，再决定是否需要重新配对。不要为了改名而删除配置目录。
- **远程工作区。** 旧版共享和终端开关不会自动沿用。已选的文件夹可能仍在设置里。重新允许申请后，请核对文件夹，再逐台授权。见[共享文件夹](REMOTE_WORKSPACE.md)。
- **系统权限。** 应用名称和可执行文件改变后，检查本地网络、文件访问和登录项。旧版和新版请分开运行。
- **传输名称。** 新发的文字保存为 `NekoLattice 文本 063616.txt` 这样的文件，同一秒发送的下一份加 `-1`。一次选择多个文件时，传输清单名为 `NekoLattice Transfer`。原文件名不变。旧版发来的文件和已有记录仍可能带有 `NekoDrop`，不需要手动改名。

## 代码里的旧名称

这些字符串已经写入文件或被其他版本使用。只改显示名称时请保留原值。

| 用途 | 保留的值 |
| --- | --- |
| Tauri identifier、数据目录 | `app.nekodrop.desktop`、`NekoDrop` |
| 前端本地存储 | `nekodrop.locale`、`nekodrop.sendQueue` 等 `nekodrop.*` 键 |
| mDNS、连接码、iroh ALPN、续传文件 | `_nekodrop._tcp.local.`、`nekodrop-v1;transport=…`、`nekodrop/1`、`.nekodrop-part` |
| 协议与会话 | `nekolink`、`nekolink/session-1/…`、签名和帧使用的原始上下文 |
| 资料包和 Adapter | `nekolink.bundle.v1`、`nekolink.adapter.v1`、`nekolink.adapter.app_manifest.v1`、`min_nekolink_version` |
| Local Bridge | 原请求路径、事件名及 `nekodrop.settings` 等客户端标识 |

## Rust 包名

2026-12-19 调整了内部目录、包名、路径依赖和 Rust 引用。桌面程序的 `[[bin]]` 名称为 `NekoLattice`。`NekoDropError` 和 `NekoLinkTransport` 等 Rust 类型仍用原名。

| 旧 package | 新 package | 目录 | Rust 路径 |
| --- | --- | --- | --- |
| `nekodrop-core` | `nekolattice-core` | `crates/nekolattice-core` | `nekolattice_core::` |
| `nekodrop-network` | `nekolattice-network` | `crates/nekolattice-network` | `nekolattice_network::` |
| `nekodrop-service` | `nekolattice-service` | `crates/nekolattice-service` | `nekolattice_service::` |
| `nekodrop-storage` | `nekolattice-storage` | `crates/nekolattice-storage` | `nekolattice_storage::` |
| `nekolink-protocol` | `nekolattice-protocol` | `crates/nekolattice-protocol` | `nekolattice_protocol::` |
| `nekodrop-desktop` | `nekolattice-desktop` | `apps/desktop/src-tauri`（目录不变） | — |
| `nekodrop-sidecar`（含 bin） | `nekolattice-sidecar` | `apps/sidecar`（目录不变） | — |

运行单个包时使用新名称，例如 `cargo test -p nekolattice-desktop`。历史审计和归档保留当时的文件路径。

## 发布前检查

1. 在 macOS 和 Windows 分别验证新安装与旧版升级。检查身份、配置、历史、授权和旧版互传，核对安装包校验和。
2. 检查仓库旧地址的跳转、本地 remote、徽章、第三方链接和更新检查地址。官方仓库为 [Hisakazu333/NekoLattice](https://github.com/Hisakazu333/NekoLattice)。
3. 历史 Release 保留原资产。仓库更名不说明域名、商标、npm、PyPI 或 crates.io 上的名称归属。
