# NekoLattice 品牌迁移

原 NekoDrop 桌面产品更名为 NekoLattice；原 NekoLink 通信底座更名为 NekoLattice Core，对外协议称 NekoLattice Protocol。未来 SDK/MCP 采用 NekoLattice SDK / MCP，尚未实现，不表示包名已注册。

本次先迁移桌面 productName、界面文字、产品定位与新安装包文件名。GitHub 仓库已由所有者更名为 [Hisakazu333/NekoLattice](https://github.com/Hisakazu333/NekoLattice)，官方链接迁移至新地址。历史 Release 资产、Tauri identifier、内部 crate/package、连接码、mDNS、线格式、加密域分隔、Bundle/Adapter schema、Local Bridge API、数据目录与存储键保留。不得全局替换机器标识，另行兼容迁移。

2026-12-19：桌面端可执行文件由 `nekodrop-desktop` 改名为 `nekolattice`（`apps/desktop/src-tauri/Cargo.toml` 的 `[[bin]]`），开发运行时 Dock / 任务管理器显示品牌名；Cargo 包名仍是 `nekodrop-desktop`，`cargo test -p nekodrop-desktop` 不变，打包脚本 `scripts/package-desktop.sh`、`scripts/package-windows.ps1` 已同步。默认收件文件夹改为 `~/Downloads/NekoLattice`，配置里仍是旧默认 `~/Downloads/NekoDrop` 的会自动迁到新默认，用户自己选过的位置不动。

## 所有者验收

- 公开 GitHub 与网页检索未检出明显同名项目。npm、PyPI、crates.io 注册接口不可访问，商标与域名待核验；并非名称可用保证。
- 合并前通过 CI，并验证 macOS / Windows 安装包、SHA256、旧版升级、配对恢复、跨版本互传、数据与设置读取。修改 productName 可能影响安装器、应用名称及系统权限；保持 identifier 不保证无缝升级。
- 仓库更名已核实；继续核对旧 URL 重定向、本地 remote、badge、更新 API、第三方引用，避免再次占用旧地址。
- 后续完善所有工程文档、内部命名和测试；不得把历史发布资产重命名或发布未经核验的包。

本次仅更新新地址与文档、不发布、不合并；现有技术标识与历史记录保留。
