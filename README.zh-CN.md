# NekoLattice

<p align="center">
  <img src="apps/desktop/src-tauri/icons/icon.png" alt="NekoLattice" width="128" height="128" />
</p>

**Languages:** [English](README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [Русский](README.ru.md) · [Español](README.es.md) · [Português (Brasil)](README.pt-BR.md)

[![官网](https://img.shields.io/badge/website-cuyitech.com-4b62b6)](https://www.cuyitech.com/nekolattice/)
[![CI](https://github.com/Hisakazu333/NekoLattice/actions/workflows/ci.yml/badge.svg)](https://github.com/Hisakazu333/NekoLattice/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/Hisakazu333/NekoLattice)](https://github.com/Hisakazu333/NekoLattice/releases)
[![Platform](https://img.shields.io/badge/platform-macOS%20%7C%20Windows-lightgrey)](#下载与安装)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)

**面向人与 AI Agent 的开源跨设备通信与个人分布式计算底座。**

在 macOS 和 Windows 之间直接传输文件、文件夹、文字和结构化资料包，或在已配对的设备之间按权限访问远程工作区与隔离终端。局域网自动发现，跨网络可选 iroh / QUIC 直连或公共中继，不依赖云盘。

NekoLattice 是 **NekoLattice Core / Protocol** 的独立桌面实现，也是后续 **NekoPapa**（桌面 AI Agent）和 **NekoBuddy**（移动端）共用设备身份、加密会话、传输与操作契约的技术基础。

> 原 NekoDrop 更名为 NekoLattice，原 NekoLink 更名为 NekoLattice Core。现有协议、设备身份和本地配置保持兼容，详见[品牌迁移说明](docs/dev/BRAND_MIGRATION.md)。

> [!CAUTION]
> **安全公告 / Security notice (2026-12-08)**
>
> `neko-drop[.]com` 及任何其他第三方下载站均非官方渠道（见 [Issue #270](https://github.com/Hisakazu333/NekoLattice/issues/270) · [官网安全公告](https://www.cuyitech.com/security/#adv-20261208)）。请勿下载或运行非官方站点提供的安装包，不要为此绕过 SmartScreen 或授予管理员权限。官方安装包仅通过[北京醋一科技官网（www.cuyitech.com/nekolattice/#download）](https://www.cuyitech.com/nekolattice/#download)与官方 [GitHub Releases](https://github.com/Hisakazu333/NekoLattice/releases) 发行，安装前请对照官网校验值与同版本 `SHA256SUMS.txt` 核对。如已运行可疑安装包，请停止使用，断开网络并检查设备。
>
> `neko-drop[.]com` and all other third-party download sites are not official distribution channels ([Issue #270](https://github.com/Hisakazu333/NekoLattice/issues/270)). Download official installers only from the [official website](https://www.cuyitech.com/nekolattice/#download) or [GitHub Releases](https://github.com/Hisakazu333/NekoLattice/releases) and verify SHA-256 / `SHA256SUMS.txt`. Do not bypass SmartScreen or grant admin privileges to unverified files.

---

![在 Work Mac 上选择 Studio PC，投递区可以拖入文件或粘贴文字](docs/assets/desktop/zh-CN.png)

*上图使用示例设备；`Design` 是 Studio PC 单独授权的共享文件夹，日常收发文件不需要开启共享。*

## 现在能做什么

完整功能边界与已知限制见 [STATUS.md](docs/product/STATUS.md)。

| 领域 | 当前状态 | 说明 |
| --- | --- | --- |
| **文件、文件夹与文字** | 可用 | 拖拽直发、`⌘N`/`Ctrl+N` 组合发送说明与附件、收件栏跨页处理、SHA-256 校验、断点续传、持久化队列、限速 |
| **局域网与跨网连接** | 可用 | mDNS 自动发现、收件码 / `IP:端口`；跨网收件默认关闭，支持 iroh / QUIC 直连或可选 n0 公共中继 |
| **身份与加密** | 可用 | 长期 Ed25519 身份、短码配对、X25519 + HKDF-SHA256 认证加密会话与逐块加密文件流（旧明文仅限手动接收普通文件） |
| **远程工作区** | 试验中（仅局域网） | 共享方选目录并逐设备授权，默认只读、退出即失效；支持浏览、编辑、上传下载续传和访问记录；隔离终端需单独批准和本机 Docker，见[使用说明](docs/dev/REMOTE_WORKSPACE.md) |
| **资料包与 Local Bridge** | 部分可用 | 结构化打包（`session` / `skill` / `workspace` / `agent_profile` / `config_snapshot`）、暂存、导入冲突策略与内容校验撤回；本机 loopback 接口 `POST /bridge/request` 供外部应用限时授权接入，见[资料包规范](docs/dev/BUNDLE_SPEC.md)与[Adapter 规范](docs/dev/ADAPTER_SPEC.md) |
| **命令行工具（Sidecar）** | 可用 | 无界面 `plan` / `send` / `receive` / `receive-iroh` / `text` |
| **NekoPapa / NekoBuddy / MCP** | 规划中 | 跨设备 Agent 任务委托、移动端接续、本地开源 MCP Server 与个人分布式计算探索，见[长期愿景](docs/product/VISION.md)与[路线图](docs/product/ROADMAP.md) |

## 架构概览

NekoLattice Core 提供应用无关的通信与安全契约，不绑定特定模型、Agent 框架或私有数据库；桌面端、通用适配器和后续上层产品共用同一底座。

```mermaid
flowchart TD
    ND["NekoLattice · 桌面互传 / 远程工作区"]
    NP["NekoPapa · 桌面 AI Agent（规划）"]
    NB["NekoBuddy · 移动端（规划）"]
    APP["其他本机应用 / 脚本"]
    UI["Tauri 2 / React 19"]
    BR["Local Bridge / Adapter（部分接入）"]
    SDK["移动端与 Agent 接入（规划）"]
    ND --> UI
    NP -.-> BR
    NB -.-> SDK
    APP --> BR
    subgraph NL["NekoLattice Core"]
        ID["设备身份 / 可信配对"]
        SES["认证加密会话 / 信封 / 能力"]
        DATA["文件 / 文字 / 资料包"]
        OPS["远程工作区（试验） / 任务操作（规划）"]
        TRANS["Transport 抽象"]
        ID --> SES
        SES --> DATA
        SES --> OPS
        DATA --> TRANS
        OPS --> TRANS
    end
    UI --> ID
    BR --> ID
    SDK -.-> ID
    TRANS --> TCP["mDNS + TCP · 局域网"]
    TRANS --> IROH["iroh / QUIC · 跨网"]
    IROH --> DIRECT["直连 NAT 穿透"]
    IROH --> RELAY["可选 n0 公共中继"]
```

*实线为已有路径，虚线为规划。远程工作区当前仅走局域网 TCP。*

* **桌面端**：Tauri 2、React 19、TypeScript、Vite（`apps/desktop`）
* **Rust 核心**：`nekolattice-core`（领域模型）、`nekolattice-protocol`（线格式与会话加密）、`nekolattice-network`（mDNS / TCP / iroh）、`nekolattice-service`（传输编排与工作区策略）、`nekolattice-storage`（落盘、续传、历史与资料包）、`nekolattice-sidecar`（CLI）。详见[架构](docs/dev/ARCHITECTURE.md)与[代码索引](docs/dev/MODULES.md)。

## 下载与安装

* **官方渠道**：[北京醋一科技官网（www.cuyitech.com/nekolattice/#download）](https://www.cuyitech.com/nekolattice/#download)是 NekoLattice 的官方发行渠道（由北京醋一科技有限公司提供官方发行与维护支持，直链官方安装包并公示 SHA-256 校验值）；本 GitHub 仓库负责开源代码、社区开发与 [GitHub Releases](https://github.com/Hisakazu333/NekoLattice/releases) 版本发布。
* **支持平台**：macOS（Apple Silicon / Intel DMG）、Windows 10 / 11 x64（NSIS 安装包）；Linux 可从源码构建无界面 CLI。NekoLattice 不是 AirDrop / Quick Share / LocalSend 协议的互通客户端，收发双方需运行兼容版本。
* **最新版本**：前往[官网下载页（v0.2.0）](https://www.cuyitech.com/nekolattice/#download)或 [GitHub Releases（v0.2.0）](https://github.com/Hisakazu333/NekoLattice/releases/tag/v0.2.0)，详见[传输使用指南](docs/guides/transfer.md)。从旧版 NekoDrop v0.1.1 升级前请先看 [v0.2.0 升级说明](docs/release-notes/v0.2.0.md#从-nekodrop-升级)（v0.1.1 不会自动检查更新）。
* **校验安装包**：当前安装包尚未签名，安装前请对照官网下载页及同版本 [`SHA256SUMS.txt`](https://github.com/Hisakazu333/NekoLattice/releases/download/v0.2.0/SHA256SUMS.txt) 核对哈希（macOS 用 `shasum -a 256 <安装包>`，Windows PowerShell 用 `Get-FileHash <安装包> -Algorithm SHA256`）。

**跨网与隐私边界**：跨网收件默认关闭。启用 n0 公共中继时，文件内容端到端加密，但中继可以看到双方 IP 地址和连接时间；v0.1.1 发送端即便在接收方选择直连模式时仍可能联系 n0。设备私钥的系统钥匙串存储、密钥轮换和安装包正式签名仍在计划中（见 [SECURITY.md](docs/dev/SECURITY.md)）。

## 开发与文档

```bash
npm ci
npm run build
cargo test --workspace
npm run tauri dev
```

无界面 CLI：`cargo run -p nekolattice-sidecar -- --help`（`receive-iroh` 不含配对确认，仅用于受控测试）。打包命令：macOS `./scripts/package-desktop.sh --dmg`，Windows `npm run package:windows -- -Bundles nsis`。

* **使用与发布**：[传输指南](docs/guides/transfer.md) · [资料包指南](docs/guides/bundles.md) · [共享文件夹](docs/dev/REMOTE_WORKSPACE.md) · [更新日志](CHANGELOG.md) · [品牌迁移](docs/dev/BRAND_MIGRATION.md)
* **规划与状态**：[当前状态](docs/product/STATUS.md) · [产品定义](docs/product/PRODUCT.md) · [路线图](docs/product/ROADMAP.md) · [长期愿景](docs/product/VISION.md)
* **开发与协议**：[开发指南](docs/dev/DEVELOPMENT.md) · [架构](docs/dev/ARCHITECTURE.md) · [模块索引](docs/dev/MODULES.md) · [协议](docs/dev/PROTOCOL.md) · [安全模型](docs/dev/SECURITY.md) · [实机测试矩阵](docs/testing/LARGE_FILE_TRANSFER_MATRIX.md) · [完整文档索引](docs/README.md)

## 参与贡献与许可

欢迎公开 Issue、Fork 和 PR。大改动请先开 Issue 讨论；Fork 后从上游 `develop` 拉主题分支，目标分支选 `develop`（见[贡献指南](CONTRIBUTING.zh-CN.md)与[工程约定](AGENTS.md)）。提交日志前请删掉收件码、私钥和个人路径；未公开漏洞请按 [SECURITY.md](SECURITY.md) 私下报告。

参与为自愿、无薪开源协作。**只有仓库所有者 [@Hisakazu333](https://github.com/Hisakazu333) 可以合并上游 PR、管理权限和发布版本**，详见[治理规则](GOVERNANCE.md)。

*External contributions are welcome via forks and pull requests targeting `develop`. This is voluntary, unpaid open-source collaboration; only the repository owner (@Hisakazu333) may merge upstream PRs or publish releases.*

本仓库采用 [Apache License 2.0](LICENSE) 许可，第三方组件许可见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。北京醋一科技有限公司通过[公司官网](https://www.cuyitech.com/nekolattice/)提供官方发行与维护支持，并保留全部社区贡献者署名。NekoLattice 与同名站点或第三方未授权下载无任何关系；NekoPapa、NekoBuddy 等上层产品的许可与发布政策各自独立。

[![Star History Chart](https://api.star-history.com/svg?repos=Hisakazu333/NekoLattice&type=Date)](https://star-history.com/#Hisakazu333/NekoLattice&Date)
