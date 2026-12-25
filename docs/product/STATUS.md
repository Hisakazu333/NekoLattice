# NekoLattice 当前状态

品牌迁移说明：原 NekoDrop / NekoLink 现对外称 NekoLattice / NekoLattice Core（NekoLattice Protocol）；内部机器标识保留。下述实现与测试状态不因改名而升级。

这份文档记录当前仓库的真实能力。以后 README、路线图和 UI 文案都应该以这里为准，避免把已完成、实验中、待接入混在一起。

更新于 2026-12-25，以下状态以桌面分支源码为准。已发布的安装包可能不同。

## 状态定义

```text
已接入
  代码存在，当前桌面端可以真实运行。

实验中
  有基础代码或接口预留，但还不能作为主流程承诺给用户。

待接入
  只允许出现在 roadmap、文档或明确标注的 UI 预告里。

不做
  当前阶段明确不进入范围。
```

## 产品能力

| 能力 | 状态 | 说明 |
| --- | --- | --- |
| macOS / Windows 桌面端 | 已接入 | Tauri 桌面工程存在，目标是安装包运行，不是浏览器页面。 |
| 桌面工作区 | 已接入 | 左侧栏常驻收件开关和远程工作区入口。主区按设备、进行中、记录、远程工作区和应用授权切换。首次使用与配对页共用像素动画，显示真实配对、发送和失败状态。收件码用于一次性发送。设置覆盖主区。本机状态合成三行，收件开关常驻侧栏底部。设备指纹分组核对，复制完整原值。「算力与工具」只在明确搜索时展示规划。 |
| 后台接收服务 | 已接入 | 应用启动后自动开启接收服务。 |
| 收件端口控制 | 已接入 | 前端会校验 1-65535；如果请求端口被占用，后端自动换端口后会回填实际监听端口。 |
| 接收端口诊断 | 已接入 | 前端会显示当前收件监听状态、实际端口、可广播的局域网地址；收件关闭时会提示打开收件或复制连接码，没有局域网地址或监听地址异常时会给出克制警告和下一步建议。 |
| 文件选择 | 已接入 | 通过桌面能力选择文件；Windows 文件选择脚本会强制使用 UTF-8 输出，避免中文路径在 IPC 前变成 `�`。 |
| 文件夹选择 | 已接入 | 可以创建文件夹传输计划。 |
| Manifest | 已接入 | 发送前生成真实文件清单。 |
| 传输前扫描/准备状态 | 已接入 | 大文件或文件夹生成 manifest 和 SHA-256 时会显示真实文件数、累计大小和当前路径，避免准备阶段像卡住。 |
| SHA-256 校验 | 已接入 | 接收完成后校验文件完整性。 |
| Transfer offer | 已接入 | 发送前需要接收端接受或拒绝；控制 JSON 帧上限已经按大目录场景提高，数千文件的 offer 不会在传输前被 256KB 旧上限拦住，同时仍保留超大控制帧拒绝。 |
| 接收请求预览 | 已接入 | 主动显示来源、文件数、总大小、前几项、断点摘要及明文警告。认证会话才显示指纹。每次确认绑定本机请求编号和传输 ID，旧提示无法批准下一笔。 |
| 接收来源入历史 | 已接入 | 接收完成后，历史记录会写入真实 offer 中的发送方 device_id 和设备名。 |
| 传输进度 | 已接入 | 收发按实际累计字节更新。断点计入起点，后续分块只计新增字节。接收卡保留来源与文件名，发送卡有速率样本时显示速度。 |
| 发送中取消 | 已接入 | 当前发送任务可以取消。 |
| 接收中取消 | 已接入 | 「进行中」只取消本机任务编号对应的连接，保留可续传断点和收件监听。关闭整个服务使用侧栏或首页的收件开关。 |
| 接收端磁盘空间预检 | 已接入 | 接收端会在接受传输前按 resume 状态估算剩余写入字节；空间不足时提前拒绝，不进入大文件 payload 传输。 |
| 发送端瞬时网络失败自动重试 | 已接入 | 连接拒绝、连接重置、超时等短暂网络错误会自动重试 1 次；用户取消、对方拒绝、校验失败、权限和路径错误不会自动重试。 |
| TCP partial offset 断点续传基础 | 已接入 | 接收端可以基于 `.nekodrop-part` 生成 resume files，发送端按 offset 只补传剩余 payload，接收端追加后做 SHA-256 校验。 |
| 接收端 resume 明细 UI | 已接入 | 接收确认卡片会在存在可续传内容时显示可继续文件数、可跳过已完成文件数和已接收字节数。 |
| 接收策略 | 已接入 | `receive_policy=block_all` 时直接拒绝外部传输；`auto_accept_trusted` 只会在 authenticated session 已验签且长期 public key 命中可信设备记录时自动接收。旧明文只能走手动兼容；如果明文请求声明了已配对设备的 device_id，会在弹出确认前拒绝。 |
| 接收目录持久化 | 已接入 | 选择或启动收件时会写入 `app_config.json`，重启后继续使用。 |
| 失败与取消 | 已接入 | 发送历史保留实际传输进度。可从记录重新发送，接收端按仍然有效的断点恢复。用户取消、明确拒绝和校验失败不会触发自动重试。 |
| 网络/传输错误提示和地址预检 | 已接入 | 连接阶段有短超时保护；连接拒绝、超时、127.0.0.1、0.0.0.0、169.254.x.x、198.18/198.19、未接入 transport、checksum 等问题会在发送/配对前或失败后转成人能看懂的提示；当前失败状态和历史详情会给一条短的下一步建议。 |
| 传输历史 | 已接入 | 可按设备、文件、方向、安全模式或状态搜索，支持打开位置、重发及删除。历史按本机 ID 去重，最多 80 条，可选 30 或 90 天过期。清空只影响确认时列出的记录，保留已接收文件。重发前复核配对时间和设备身份，失效目标要重新选择。 |
| 存储与记录 | 已接入 | 按需统计收件目录，跳过链接，最多检查 5 万项、深度 24 层，截断时标注。续传后缀仅用于统计。每个收件目录最多追踪 256 笔本机中断记录。清理前复查文件身份、大小、修改时间和摘要，跳过未登记、变更或正在接收的文件。手动清理需确认。自动清理默认关闭，可选 7 或 30 天，在启动时检查当前目录。 |
| 传输安全状态 UI | 已接入 | 来件和历史按宿主返回的 `security_mode` 显示已认证加密、已加密或未加密。未配对的已认证会话仍需手动确认。旧记录缺少该字段时留空。 |
| 连接码兜底 | 已接入 | 自动发现失败时可手动连接；支持完整连接码和 `IP:端口` 直连输入。 |
| 本机目标拒绝 | 已接入 | 连接码或历史记录携带本机 device_id，或手动目标指向任一本机局域网 IP 时，发送入口会拒绝把文件发给自己。 |
| mDNS / DNS-SD 发现 | 已接入 | 同局域网自动发现附近设备。 |
| 发现诊断短提示 | 已接入 | 无设备、未广播、广播异常、发现异常时给出克制的下一步提示；提示会按本机平台聚焦 Windows 专用网络或 macOS 本地网络，并保留备用码作为兜底路径。 |
| 设备离线过期 | 已接入 | 附近设备不会永久假在线。 |
| 设备身份 | 已接入 | 每台设备有稳定 device_id、Ed25519 public key 和 fingerprint。 |
| 远程工作区 | 实验中 | 仅局域网。全新配置和旧版升级都默认关闭，目标端允许申请后才监听 TCP 45822。配对只验证签名身份。未选择共享文件夹时拒绝文件操作，未获授权看不到目录名。当前支持一个共享根，每台设备可分配该根或其中一个子目录。默认只读、本次运行，可选读写、读写和删除、1 小时或长期。两端显示授权剩余时间和失效条件。撤权、关闭或更换共享、解除配对会使旧授权失效。见 [权限与验收](../dev/REMOTE_WORKSPACE.md)。 |
| 访问申请与记录 | 实验中 | 目标端核对设备名、指纹和申请说明。60 秒未确认即过期，拒绝后有冷却期。访问中可撤权。本机保留最近 500 条授权、文件操作、版本冲突与终端会话记录，可筛选和清空。无终端内容和文件正文。见 [服务层测试](../../crates/nekolattice-service/src/workspace/policy_tests.rs)。 |
| 远程文件 | 实验中 | 按授权浏览、新建、重命名、删除，文本编辑上限 256 KiB。目标端比对 SHA-256、暂存并替换。冲突时可比较、采用目标端内容、明确覆盖或另存副本。撤权后未保存的草稿可复制。单文件上传下载同名拒绝覆盖，内容回读校验 SHA-256。 |
| 工作区任务 | 实验中 | 发起端的「进行中」统一显示普通收发和工作区任务，离开页面不取消。可暂停、继续、取消，断网自动重连。单次等待最多 10 分钟，须保持进程、授权和原文件有效。双方支持断点确认时上传可恢复，断电或退出不保证保留任务。结果写入「记录」。见 [复制测试](../../crates/nekolattice-service/src/workspace/copy/tests/resume.rs) 与 [TCP 回环](../../apps/desktop/src-tauri/src/commands/tests/workspace_copy.rs)。 |
| 隔离终端 | 实验中 | 默认关闭。已获文件夹授权的设备仍须逐次申请。仅在目标端本地 Docker 和指定 Linux 镜像可用时启动独立 Alpine sh PTY。无外网、无宿主目录挂载，支持 Ctrl+C 和调整尺寸。可从目标端断开，掉线、空闲或会话到期自动结束。见 [容器测试](../../crates/nekolattice-service/src/workspace/sandbox/tests.rs)。 |
| 可信配对基础 | 已接入 | 双端核对配对码，允许接受、拒绝和解除配对。核验公钥和指纹，已配对身份变化时停止发送。旧确认不能批准后续请求，重新配对不继承旧任务的发送授权。 |
| 可信发送校验 | 已接入 | 后端发送到附近设备前会校验 device_id + public key + fingerprint 已在可信设备中，未配对设备不能绕过 UI 直接收文件。 |
| 可信设备地址刷新 | 已接入 | 自动发现扫到可信设备时，会用 device_id + public key + fingerprint 更新可信记录里的 host、port 和 last_seen；收到可信设备真实来件或主动发送成功后也会刷新 last_seen；可信设备列表按最近活跃优先恢复，并按 device_id 去重。 |
| 备用码复制兜底 | 已接入 | 系统剪贴板写入失败时会尝试 DOM fallback，并给出失败提示。 |
| 设备管理页 | 已接入 | 可信设备依身份匹配在线状态，设备页显示收发进度、别名、共享及权限。离线时禁用直接投送，提供上线提示。附近未配对设备须先配对，也可用对方提供的收件码。 |
| 设置与应用授权 | 已接入 | 设置包括设备名、语言、主题、动效、收件目录、端口、策略、限速、共享、数据保留和版本检查。AI 与应用页显示实际的 Local Bridge 申请、已授权范围及剩余时间。可单项或全部撤销，未授权项折叠。授权和操作确认绑定申请身份，过期的申请必须重新确认。 |
| 桌面状态刷新 | 已接入 | 实时收件、待确认、配对、传输和发现状态通过一个桌面 snapshot 刷新；设备列表、可信设备和传输历史改为按页面需要慢刷新并避免重叠轮询；相同状态不会重复写入 React state，降低 macOS 和 Windows 启动后持续卡顿。 |
| 跨网收件（iroh） | 已接入 | 默认关闭。新版本按连接码选择直连或可用中继，直连使用禁用中继的 QUIC 端点。旧版发送端仍可能连接 n0。公共中继仅转发密文，可以看到 IP 和连接时间。跨网与局域网共用收件确认，局域网发现和传输仍用 mDNS 和 TCP。 |
| 界面语言 | 已接入 | 10 种：简体中文、繁體中文、English、日本語、한국어、Español、Français、Deutsch、Português (Brasil)、Русский，设置 → 通用里切换，首次打开跟随系统；宿主返回的错误和系统选择窗口的标题一起跟随。简体以外的译文没有经过母语者校对；从右往左写的语言还不支持。 |
| 文本快送 | 已接入 | 设备页可粘贴、多行编辑，⌘↩ 或 Ctrl+↩ 发送。保留原文空白，临时文件走普通传输流程。成功接收单个不超过 2 MiB 的 UTF-8 `.txt` 后可从记录手动复制。自动复制可关闭，不回放启动前的记录。 |
| 发送队列 | 已接入 | 忙时排队，保留目标身份、路径与暂停状态。重启后重建待发状态。只对可重试的连接错误自动重试一次，失败可查看原因。 |
| 发送暂停 / 继续 | 已接入 | 暂停时保留任务和接收端断点。继续前重新校验目标与可恢复偏移。 |
| 发送限速 | 已接入 | 设置页可设 KB/s 上限（0 为不限）；sidecar `send` / `text` 也支持 `--limit <KB/s>`。 |
| 拖拽直发 | 已接入 | 拖到可用设备目标或设备页投递区发送。模态窗口、菜单和设置层遮挡时禁止向后方设备投递。 |
| 按设备归档 | 已接入 | 开启 `organize_receive_by_device` 后，接收完成的文件移入「接收目录/发送设备名/」，历史路径同步改写。 |
| 应用内更新检查 | 已接入 | 启动后读取 GitHub Releases 最新 tag，语义化版本比较后只在设置页提示（不自动下载、不静默安装）；检查失败静默。安装包仍未签名，自动更新未启用。 |
| sidecar CLI 跨网 / 文本命令 | 已接入 | `nekolattice-sidecar receive-iroh <receive-dir> [--relay]` 跨网接收（`--relay` 启用 n0 公共中继，默认纯直连）；`text <target> <文本>` 文本快送，`send` / `text` 支持 `--limit <KB/s>`。CLI iroh 接收不处理配对（明确 decline pairing），建议只在受控环境使用。 |
| macOS DMG | 已接入 | `scripts/package-desktop.sh --dmg`；Release 流水线同时产出 Apple Silicon（`aarch64.dmg`）和 Intel（交叉编译 `x64.dmg`）两种安装包。 |
| Windows NSIS / MSI | 已接入 | `scripts/package-windows.ps1`；Release 流水线产出 `x64-setup.exe`。 |

## 协议与传输

| 能力 | 状态 | 说明 |
| --- | --- | --- |
| `nekolattice-protocol` | 已接入 | 独立 crate，不依赖 Tauri / React。 |
| Envelope | 已接入 | 包含 protocol、version、session_id、message_id、kind、capabilities、payload。 |
| Capability | 已接入 | 文件、配对、加密、Agent、状态同步等能力枚举。 |
| Device identity model | 已接入 | desktop / phone / tablet / OpenHarmony / NAS / Agent 等设备类型。 |
| Device hello | 已接入 | 用于设备发现和能力说明；桌面端声明文件传输、SHA-256、配对、加密 session 和实验中的 `AgentCommand` / `DesktopAgentHost` 远程工作区能力，不声明 OpenNeko Agent。 |
| Encrypted session control | 部分接入 | 桌面 TCP 传输主线已经建立 `session.hello` / `session.ready`，基于 X25519 和 HKDF-SHA256 派生会话 key，并让 `file.offer` / `file.accept` / `file.decline` 走 encrypted `session.control`；接收端会校验 session identity 和实际发送方身份一致，offer / decision 控制消息读取路径已接入 replay window。桌面真实发送/接收路径已交换并验签 `session.identity`，签名不匹配会拒绝 session；如果对方已经在可信设备记录里，authenticated session 还会钉到记录里保存的长期 public key。旧明文路径现在标记为 `legacy_plain`，只能手动确认；明文请求只要声明了已配对设备的 device_id 就会拒绝，不会自动接受，也不会刷新可信设备状态。 |
| Session identity binding 签名模型 | 已接入 | `nekolattice-protocol` 已能从 verified handshake 生成 initiator / responder identity binding，并提供稳定 canonical payload hash，把 session_id、设备 ID、fingerprint、session ephemeral key 和 handshake_hash 绑定到签名材料；协议层已有 Ed25519 `SignedSessionIdentityBinding`，桌面 `device_identity.json` schema v2 会持久化本机签名 seed 并迁移旧 schema v1。`session.identity` 会在 `session.ready` 后、encrypted control 前交换，双方验签通过后才继续传输。 |
| Encrypted file stream | 部分接入 | encrypted session 发送/接收路径已经把文件 payload 切成加密 file frames，frame AAD 绑定 transfer_id、manifest_path、offset 和 plain_size；接收端会按 reader 读取逐帧解密，不再先把单文件 payload 全部解密进内存；旧明文文件流路径仍保留给 plain offer 兼容，但已经从可信设备状态更新和自动接收路径隔离。 |
| Pairing message | 已接入 | request / accept / reject 基础消息。 |
| File offer / decision | 已接入 | file.offer / file.accept / file.decline；桌面端发送 offer 会携带发送方 device_id、设备名和 fingerprint；协议校验会拒绝空 root_name、不安全 manifest_path、Windows 不安全路径片段和半截 sender identity。 |
| TCP transport | 已接入 | 当前真实传输主线；接收文件帧数量有上限，并会按已接受 offer 的 file_count 做早期校验。 |
| Transport 抽象 | 已接入 | `NekoLinkTransport`、`Endpoint`、`TransportKind`、`TcpTransport`。 |
| iroh transport | 已接入 | [iroh_transport.rs](../../crates/nekolattice-network/src/iroh_transport.rs) 在发送端分开直连与中继端点，收件可选 `off`、`direct`、`relay`。复用会话、文件帧与资料包处理。桌面生成的直连码通过了认证 QUIC 回环与 SHA-256 校验。旧版本和不同 NAT 下的联网效果需单独验证。 |
| Relay / P2P transport | 部分接入 | iroh 内置的 n0 公共中继和 QUIC NAT 打洞已随 iroh transport 接入（relay / direct 模式）；自建 Relay 服务器和 iroh 之外的独立 P2P transport 仍未实现。 |
| NekoLattice bundle manifest | 部分接入 | [BUNDLE_SPEC.md](../dev/BUNDLE_SPEC.md) 已定义包结构、权限、校验和导入边界；`nekolattice-protocol` 已有 bundle manifest、checksums、permissions 类型和校验，`nekolattice-storage` 已能识别、校验、保存到 staging，也能把用户选择的目录打成 v1 bundle；`nekolattice-service` 已有接收完成后的 staged bundle report。桌面端的资料包创建入口已收进发送页，收到的 staged bundle 在收件流程里查看、删除和手动导入到本机导入区；导入计划会暴露将写入的文件数和冲突文件，默认拒绝覆盖，也支持重命名导入和跳过冲突文件；导入使用临时目录落盘，失败不留下半成品目标目录；成功后会写入 import receipt，记录目标目录、策略、实际导入和跳过的 payload 路径。现在可以基于 receipt 执行保守撤回：只删除本次导入记录里的文件，跳过冲突策略保留下来的既有文件，不写入第三方应用目录。桌面端会清理过期暂存，删除、导入失败、已导入、可撤回和已撤回状态会留在收件流程里。`bundle.send` 的本机 local bridge 执行入口现在可以消费待执行动作并交给桌面发送主线；`bundle.import` 可以消费待执行动作并把 staged bundle 导入本机导入区，结果会记录所用冲突策略、跳过文件数、receipt 和可撤回文件数；`bundle.rollback` 可以消费待执行动作并撤回 NekoLattice 本机导入区里的本次导入文件。`skill`、`session`、`workspace`、`agent_profile` 只允许 authenticated encrypted session 进入 staging / import；legacy plain 和非认证 encrypted session 收到这些 bundle 形态目录时只按普通文件保存。服务层已有 `received_bundle_staging_block_reason`，把阻断原因固定为 `legacy_plain` 或 `sensitive_bundle_requires_authenticated_session`，方便后续 relay / iroh 传输也复用同一条边界。上层应用自动导出 session / skill / workspace 还没有接入。 |
| Adapter 规范和 bundle 样例 | 部分接入 | [ADAPTER_SPEC.md](../dev/ADAPTER_SPEC.md) 已定义上层应用导出/导入 bundle 的边界、`nekolink.adapter.v1` descriptor 和 `nekolink.adapter.app_manifest.v1` app manifest；[bundle-samples](../bundle-samples) 提供 `skill`、`session`、`workspace`、`agent_profile`、`config_snapshot` 五类可校验样例；[generic-adapter](../examples/generic-adapter) 能生成并校验通用 adapter descriptor，也能生成 app manifest，把上层应用的逻辑资源映射到 bundle 类型、runtime action、权限 scope、冲突策略和迁移策略，且拒绝把本机路径写进 manifest。示例还能生成导出、授权、发送、按动作观察事件、cursor 恢复、`event-state` watch loop 摘要、详情、带冲突策略的导入、按动作 `request_id` 精确查询 pending / running / result、演示超时重试复用同一个动作 `request_id`、按 `bundle.detail` 响应推导 receipt / rollback 状态、回滚请求和回滚结果查询的通用请求序列；`contract` 命令会输出 dry-run plan、action lifecycle、receipt state 和 rollback blocking reason 的固定集合，并明确 adapter 控制流优先读 `lifecycle_status`。workflow 可以从 app manifest resource 推导 bundle type、runtime action 和 bridge scope，避免上层应用在每步重复声明类型；示例也演示上层应用把已校验 bundle dry-run 到自己的数据目录、再写 adapter 私有 receipt、按 receipt 保守撤回未被改写的本次导入文件；dry-run 会返回 `generic.adapter.import_plan.v1`，状态固定为 `would_import`、`would_conflict`、`would_skip` 或 `cannot_import`；full-loop workflow 可以显式带出 `adapter_import_dry_run`、`adapter_import_confirm`、`adapter_import_target` 和 `adapter_rollback_target` 这些应用侧步骤，但只有调用方提供目标目录或 adapter receipt 时才输出，避免把 NekoLattice 描述成会自动写第三方应用目录。示例默认只申请 `bundle.read`，完整发送/导入/撤回流程会显式申请 `bundle.send`、`bundle.import.request` 和 `transfer.status.read`，并拒绝给 `skill`、`session`、`workspace`、`agent_profile` 关闭可信目标要求。真实上层应用 adapter 还没有接入。 |
| 本机 local bridge 协议模型 | 部分接入 | `nekolattice-protocol` 已定义 `LocalBridgeRequest` / `LocalBridgeEvent` 的 JSON 模型，覆盖查询设备、申请本机授权、查询 staged bundle 详情、发送 bundle、收到 bundle 通知、请求导入、请求撤回导入、查询传输状态、查询动作结果和 `events.poll` 事件轮询；请求可以带本机 `client` 标识，授权申请已有通用 scope：`device.read`、`transfer.status.read`、`bundle.read`、`bundle.send`、`bundle.import.request`。桌面端内部 handler 可以把只读请求映射到可信设备、staged bundle 列表/详情、导入 receipt 详情和 transfer status，并区分 `read_only` / `requires_user_confirmation`、`anonymous` / `identified`；`devices.list` 需要 `device.read` 授权，只有同时有 `bundle.read` 时才在列表响应里返回 staged bundle 摘要；`bundle.detail` 需要 `bundle.read` 授权，`transfer.status` 需要 `transfer.status.read` 授权。设置页可以触发一次内部 `devices.list` 只读自测，并显示 localhost runtime 的真实监听状态、地址、待确认授权、已授权数量、待执行动作数量、待执行细节和最近结果失败原因。桌面端启动时会开启只绑定 `127.0.0.1` 的 localhost runtime，只接受 `POST /bridge/request`，请求体有大小上限；只读请求和授权申请走同一套 handler。用户确认授权码后，runtime 会记录该 client 的限时权限并写入本机授权文件；下次启动会恢复未过期授权，运行时只刷新成功响应实际使用到的 scope 的最近使用时间。授权匹配按 `client_id`、`app_kind`、scope 和过期时间判断，不再只看 `client_id`。已授权 client 调用 `bundle.send` / `bundle.import` / `bundle.rollback` 时，runtime 会把请求写入内存待执行队列，后台 worker 会自动消费；同一 `client_id`、同一 `app_kind`、同一动作类型和同一 `request_id` 的 pending 重试会替换旧动作，不同动作类型或不同 client identity 不会互相覆盖；设置页可以查看概要并移除这些待执行动作；`bundle.send` 会先做 preflight，敏感 bundle 不能关闭可信目标要求，再复用现有 authenticated send 主线发送到目标设备；`bundle.import` 可以按 FIFO 消费待执行动作，并把 staged bundle 导入本机导入区，支持 `reject`、`rename`、`skip_conflicts`；`bundle.rollback` 只撤回 NekoLattice 本机导入区的 receipt 文件清单。动作生命周期会写入 `queued`、`running`、`succeeded`、`failed`、`conflict`、`cancelled`，授权 client 可通过 `events.poll` 的 `action.updated` 持续观察，也可用 `actions.results` 补偿查询自己的最新动作状态；传 `action_request_id` 时只查指定动作，结果表没有终态但动作仍在同 client identity 待执行队列时会返回脱敏 `queued`，queued `bundle.import` 和 `bundle.rollback` 会带公开 `bundle_id`，已有执行状态时会返回 `running` 或终态结果；不传时按时间游标返回最近结果。普通列表、事件和结果都不暴露本机 `bundle_root`，action 事件和 action result 查询都按 `client_id`、`app_kind` 和授权 scope 过滤。runtime 现在有内存事件队列，真实发送/接收主流程会写入 `transfer.updated`，收到 staged bundle 会写入 `bundle.received`；已授权 client 可用 `events.poll` 轮询快照、短等待新事件，或传 `action_request_id` 只观察某个动作；cursor 只对当前 client 可见的事件流有效，指向裁剪、无权限或其他 client 事件时会返回 `missing` 让调用方从快照重拉；事件响应会返回当前授权视图的可见 first/last/count，不暴露全局队列统计。 |

## 当前不能宣传为已完成

- MCP 服务与客户端、NekoPapa 接入、应用调用算力和工具的授权、算力与工具调度
- 自建 Relay 服务器（iroh relay 模式当前依赖 n0 公共中继）
- iroh 跨网远程工作区、多共享根、应用重启后恢复工作区任务及 Local Bridge 变更事件。隔离终端不提供宿主账号、宿主目录或任意第三方全屏程序兼容性保证
- [#296](https://github.com/Hisakazu333/NekoLattice/issues/296) 已做同机双端验证，两台实体机的局域网验收仍待进行。[#297](https://github.com/Hisakazu333/NekoLattice/issues/297) 的后续传输和操作结果查询未全部完成
- key rotation / OS keychain 级别的长期密钥管理
- 手机端互传主流程
- OpenNeko Agent 指令通道
- 上层应用自动导出和直接写入 NekoLattice bundle
- 本机 local bridge 真正长连接事件流订阅接口
- NekoState 状态同步
- 系统级 Windows 防火墙自动配置
- 安装包代码签名和自动更新（当前安装包未签名，应用内只做新版本提示）
- 云账号 / 云盘 / 中心化文件存储

## 下一阶段重点

```text
V0.6.x
  工程结构治理：
  当前分层还能继续演进，桌面 commands、App.tsx 和全局 CSS 仍是热点文件；协议 lib.rs、TCP file 和 service lib 已于 2026-12 按职责拆分（#284、#286、#285）。后续功能迭代要边做边拆：新命令族进 commands/<area>.rs，新页面状态进 views/<View>.tsx，新协议域在 nekolattice-protocol/src/ 下另建同级模块。目标不是重写，而是避免主线变成难维护的大文件堆。

V0.6
  桌面 LAN 互传已经进入 beta 收口：
  大目录 offer、进度、历史、续传、失败恢复、设备发现和性能轮询都已接入；后续只继续补实机验证、发布记录和少量阻塞级体验问题。

V0.7
  加密 session 接入桌面主线：
  file.offer / file.accept / file.decline 已经走 encrypted session.control，offer / decision 控制消息读取路径已接入 replay window；encrypted session 路径的文件 payload 已经进入加密 file frames，接收端已改为逐帧 streaming 解密。session.identity 签名校验、可信设备 public key pinning、legacy plain 隔离和 authenticated trusted auto-accept 策略已接入。

V0.8
  NekoLattice Core 上层包格式：
  定义 bundle manifest，为 skills、session、agent profile、workspace 这类上层数据传输提供统一校验、权限和兼容边界；桌面端已有 staging、预览、导入计划、冲突文件提示、删除、过期清理、重命名导入、跳过冲突、import receipt、回滚计划、保守撤回执行和手动导入到本机导入区；local bridge 已有 localhost runtime、授权、待执行队列、动作结果、事件轮询和 `bundle.rollback`。下一步补真实上层应用适配和导入到第三方应用后的回滚协议。

V0.9
  transport 技术验证：
  TCP 保持默认稳定路径；iroh 已作为第二 transport 接入（QUIC + NAT 穿透，直连 / n0 中继两种模式，桌面收件 off / direct / relay 可选）。后续深化方向是自建 relay 服务器、更多 NAT 场景实机验证和跨网收件体验，不直接替换现有桌面互传主线。
```

## 文档维护规则

- 新增真实功能后，先更新本文件。
- UI 出现的功能必须能在本文件找到状态。
- README 只能引用本文件中的真实能力。
- Roadmap 只能把未完成能力写成未来计划。
- 占位设备、占位历史、占位进度、占位配对和占位扫描结果不能描述为已实现能力。
