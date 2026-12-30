# Rust 协议库

[English](NEKOLINK.en.md)

在 Rust 中用 `nekolattice_protocol::TransferOffer` 读取发送清单。Cargo 依赖名是 `nekolattice-protocol`。抓到的 JSON 中仍然会看到 `"protocol": "nekolink"`，这是两端约定的标识。其他保留名称见[更名记录](../BRAND_MIGRATION.md)。

## 跟踪一份发送清单

1. [`TransferOffer`](../../../crates/nekolattice-protocol/src/transfer.rs) 保存传输 ID、根名称、文件数、字节总量和文件列表。每个 `TransferOfferFile` 含相对路径 `manifest_path`、字节数 `size` 和 `sha256`。`validate` 检查清单内的约束。
2. [`write_transfer_offer`](../../../crates/nekolattice-network/src/tcp_file/control.rs) 把清单放入 `Envelope`，写出 `file.offer`。接收端解码后还要验证消息种类。加密会话的封装和帧顺序见[线格式](../PROTOCOL.md)。
3. 对端用 `file.accept` 或 `file.decline` 回答。接受时可以带续传位置。发送端要核对返回的路径和偏移量，见[续传处理](../../../crates/nekolattice-network/src/tcp_file/resume.rs)。
4. 加密会话中，收件端写入并校验文件后返回 `transfer.complete`。发送端[检查传输 ID 和 `verified`](../../../crates/nekolattice-service/src/session.rs)。回执还包含文件数和总字节数。旧版明文路径没有这步确认。

## 其他类型放在哪

| 改动 | 定义 | 对照测试 |
| --- | --- | --- |
| 消息名、消息头 | [envelope.rs](../../../crates/nekolattice-protocol/src/envelope.rs) | [控制帧](../../../crates/nekolattice-network/src/tcp_file/tests/control_frames.rs) |
| 设备身份、配对 | [identity.rs](../../../crates/nekolattice-protocol/src/identity.rs)、[pairing.rs](../../../crates/nekolattice-protocol/src/pairing.rs) | [设备身份](../../../crates/nekolattice-protocol/src/tests/identity.rs) |
| 会话协商、帧头 | [session_handshake.rs](../../../crates/nekolattice-protocol/src/session_handshake.rs)、[session_traffic.rs](../../../crates/nekolattice-protocol/src/session_traffic.rs) | [协商](../../../crates/nekolattice-protocol/src/tests/session_negotiation.rs)、[加密帧](../../../crates/nekolattice-network/src/tcp_file/tests/encrypted_frames.rs) |
| 资料包清单 | [bundle.rs](../../../crates/nekolattice-protocol/src/bundle.rs) | [清单校验](../../../crates/nekolattice-protocol/src/tests/bundle.rs) |
| 本机桥接请求和事件 | [bridge_request.rs](../../../crates/nekolattice-protocol/src/bridge_request.rs)、[bridge_event.rs](../../../crates/nekolattice-protocol/src/bridge_event.rs) | [请求校验](../../../crates/nekolattice-protocol/src/tests/bridge.rs) |
| 工作区授权和操作 | [workspace.rs](../../../crates/nekolattice-protocol/src/workspace.rs) | [工作区测试步骤](../../testing/REMOTE_WORKSPACE.md) |

`MessageKind` 也列出 `agent.command`、`agent.result`、`companion.state` 和 `state.sync`。仅能解析这些名字，不代表桌面端提供对应服务。接入应用时请使用[已支持的请求](../ADAPTER_SPEC.md)。

## 加一个字段时

先用一条旧版消息覆盖缺字段的情况，再记录新版发给旧端的行为。兼容字段需明确省略、空数组和 `null` 的含义。涉及签名或会话数据时，还要核对两端使用的字节序列。库对外导出的类型可在 [lib.rs](../../../crates/nekolattice-protocol/src/lib.rs) 查到。

```sh
cargo test -p nekolattice-protocol
cargo test -p nekolattice-network
cargo test -p nekolattice-service
```

要接入另一种传输方式，从 [`Endpoint` 和 `TransportStream`](../../../crates/nekolattice-network/src/transport.rs) 开始。连接建立、超时及读写由网络层处理。收件人是否接受、文件存在哪以及何时更新历史，分别由服务层和存储层处理。
