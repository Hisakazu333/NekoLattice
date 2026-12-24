# NekoLattice 品牌迁移

原 NekoDrop 桌面产品更名为 NekoLattice；原 NekoLink 通信底座更名为 NekoLattice Core，对外协议称 NekoLattice Protocol。未来 SDK/MCP 采用 NekoLattice SDK / MCP，尚未实现，不表示包名已注册。

本次先迁移桌面 productName、界面文字、产品定位与新安装包文件名。GitHub 仓库已由所有者更名为 [Hisakazu333/NekoLattice](https://github.com/Hisakazu333/NekoLattice)，官方链接迁移至新地址。历史 Release 资产、Tauri identifier、连接码、mDNS、线格式、加密域分隔、Bundle/Adapter schema、Local Bridge API、数据目录与存储键保留；内部 crate/package 已于 2026-12-19 改名，见下文「内部 crate 改名」。不得全局替换机器标识，另行兼容迁移。

2026-12-19：桌面端可执行文件由 `nekodrop-desktop` 改名为 `NekoLattice`（`apps/desktop/src-tauri/Cargo.toml` 的 `[[bin]]`），开发运行时 Dock / 任务管理器显示品牌名；Cargo 包名同日改为 `nekolattice-desktop`（见下文「内部 crate 改名」），单独跑桌面测试用 `cargo test -p nekolattice-desktop`；打包脚本 `scripts/package-desktop.sh`、`scripts/package-windows.ps1` 已同步。默认收件文件夹改为 `~/Downloads/NekoLattice`，配置里仍是旧默认 `~/Downloads/NekoDrop` 的会自动迁到新默认，用户自己选过的位置不动。

## 所有者验收

- 公开 GitHub 与网页检索未检出明显同名项目。npm、PyPI、crates.io 注册接口不可访问，商标与域名待核验；并非名称可用保证。
- 合并前通过 CI，并验证 macOS / Windows 安装包、SHA256、旧版升级、配对恢复、跨版本互传、数据与设置读取。修改 productName 可能影响安装器、应用名称及系统权限；保持 identifier 不保证无缝升级。
- 仓库更名已核实；继续核对旧 URL 重定向、本地 remote、badge、更新 API、第三方引用，避免再次占用旧地址。
- 后续完善所有工程文档、内部命名和测试；不得把历史发布资产重命名或发布未经核验的包。

本次仅更新新地址与文档、不发布、不合并；现有技术标识与历史记录保留。

## 内部 crate 改名（2026-12-19）

所有者要求内部 crate 也跟随新品牌，这是一次有意的一次性改名，此后不再改 crate 名。只改目录、Cargo package 名、path 依赖与 Rust 路径，没有做全局字符串替换；`Cargo.lock` 由 cargo 重新生成，第三方依赖版本不变。

| 旧 package | 新 package | 目录 | Rust 路径 |
| --- | --- | --- | --- |
| `nekodrop-core` | `nekolattice-core` | `crates/nekolattice-core` | `nekolattice_core::` |
| `nekodrop-network` | `nekolattice-network` | `crates/nekolattice-network` | `nekolattice_network::` |
| `nekodrop-service` | `nekolattice-service` | `crates/nekolattice-service` | `nekolattice_service::` |
| `nekodrop-storage` | `nekolattice-storage` | `crates/nekolattice-storage` | `nekolattice_storage::` |
| `nekolink-protocol` | `nekolattice-protocol` | `crates/nekolattice-protocol` | `nekolattice_protocol::` |
| `nekodrop-desktop` | `nekolattice-desktop` | `apps/desktop/src-tauri`（目录不变） | — |
| `nekodrop-sidecar`（含 bin） | `nekolattice-sidecar` | `apps/sidecar`（目录不变） | — |

`cargo test -p` / `cargo run -p` 改用新包名，例如 `cargo run -p nekolattice-sidecar -- --help`。桌面可执行文件由 `[[bin]]` 指定为 `NekoLattice`，不随包名变化；`scripts/package-desktop.sh`、`scripts/package-windows.ps1` 按这个文件名取产物。

刻意保留、不得随 crate 名替换的线上与数据标识：

- mDNS 服务类型 `_nekodrop._tcp.local.`。
- 连接码前缀 `nekodrop-v1;transport=…`。
- 断点续传后缀 `.nekodrop-part`。
- 协议名 `nekolink`（`PROTOCOL_NAME`：信封 `protocol` 字段、握手 transcript 与身份绑定哈希、AEAD 关联数据、会话密钥派生上下文 `nekolink/session-1/…`）、serde 字段名（如 `min_nekolink_version`）。
- Bundle / Adapter schema：`nekolink.bundle.v1`、`nekolink.adapter.v1`、`nekolink.adapter.app_manifest.v1`。
- Local Bridge API 与 client 标识（如 `nekodrop.settings`）。
- 数据目录 `NekoDrop`（`app_config_dir()`：设备身份、可信设备、传输历史、Local Bridge 授权、应用配置与 Bundle 暂存 / 导入目录）。
- Tauri identifier `app.nekodrop.desktop`。
- 前端存储键 `nekodrop.*`（如 `nekodrop.locale`、`nekodrop.sendQueue`）。

与 v0.1.1 互通不受影响：运行时代码不读取 `CARGO_PKG_NAME`、`CARGO_CRATE_NAME`、`module_path!` 或类型名，crate 名不进入任何线格式、签名材料、存储键或文件路径；决定互通与数据延续的是上面保留的标识。Rust 类型名（如 `NekoDropError`、`NekoLinkTransport`）不属于本次范围，未改。`docs/archive/`、`docs/dev/audit-2026-10-03.md` 与 `AGENTS.md` 的「已完成」快照是历史记录，保留当时的旧路径。
