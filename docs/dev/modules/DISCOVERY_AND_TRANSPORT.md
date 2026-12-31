# 找不到设备，还是连不上？

[English](DISCOVERY_AND_TRANSPORT.en.md)

先在接收端打开收件，复制当前收件码。在发送端用这个码试一次。能收到文件，说明这条连接可用，可以先查发现服务。用码也连不上，先看码里的地址和端口。

操作步骤见[传输指南](../../guides/transfer.md)。下面的代码位置对应开发分支。

## 附近的设备从哪来

[桌面端发现服务](../../../apps/desktop/src-tauri/src/discovery.rs)浏览 `_nekodrop._tcp.local.`。只有打开收件且允许附近设备发现本机时，桌面端才公布自己的地址。关闭可见性后，知道可达地址的发送端仍能请求发送。要停止收件，请关掉收件开关。

- `advertise_key` 决定是否发布。广播线程每 2 秒检查一次状态。改名、换端口或关闭收件都会改变注册结果。
- 收到解析结果后，`add_or_update_device` 从 TXT 读取 `device_id`、`device_name`、`platform`、`public_key` 和 `fingerprint`。`first_ip_addr` 选择第一个 IPv4 地址。VPN、虚拟网卡或多张网卡可能让这个地址对另一台电脑不可达。
- 附近列表按设备 ID 或主机地址更新。服务消失会移除对应记录，未刷新的条目在 10 分钟后过期。局域网中出现的设备默认不受信任。
- `refresh_trusted_device_endpoint` 只更新已匹配的配对记录。地址、端口、名字或平台变化时立即更新。其余情况下，两次写入相隔至少 30 秒。

发现依赖局域网的多播。访客网络可能禁止终端互访，路由器也可能只拦多播。把这两种情况分开测，能省下不少排查时间。

## 收件码里有什么

一个最短的 TCP 示例，地址取自文档专用网段。

```text
nekodrop-v1;transport=tcp;host=192.0.2.12;port=45821
```

[`ConnectionTicket`](../../../crates/nekolattice-network/src/connection_ticket.rs) 按分号拆字段，再对每个值做百分号解码。编码时按 UTF-8 字节处理。例如 `name=My%20Mac` 会显示为 `My Mac`。旧前缀 `nekodrop-v1` 仍在使用。

| 传输方式 | 地址字段 | 排查要点 |
| --- | --- | --- |
| `tcp` | `host`、`port` | 接收端在监听这个端口吗？另一台电脑能访问这张网卡吗？ |
| `iroh` | `node`，可带 `addrs`、`relay` | 双方版本、直连地址和网络策略是否允许建立 QUIC 连接？ |

`addrs` 先用逗号连接，再整体编码。两类码都可以附带 `device_id`、`name`、`kind`、`platform` 和 `fingerprint`。任何人都能拼出一串带名字的码。首次配对时请在两台设备上核对短码。

## 直连和中继

跨网收件默认关闭。[iroh 实现](../../../crates/nekolattice-network/src/iroh_transport.rs)使用 `nekodrop/1` 作为 ALPN，连接超时为 30 秒。当前发送端按码里是否有 `relay` 选择端点。直连端点禁用中继；在 Windows 上首次绑定纯直连端点时会通过 [windows_gso.rs](../../../crates/nekolattice-network/src/iroh_transport/windows_gso.rs) 在 `127.0.0.1` 做一次回环探测，出现丢包、错误或超时时关闭 UDP 分段卸载（GSO）以防静默丢包卡死。旧版发送端可能仍会连接 n0。

启用 n0 公共中继后，中继转发密文，可以看到连接双方的 IP、时间等元数据。分享日志前请删掉完整收件码、公钥、指纹、设备名和真实网络地址。

远程工作区使用独立的局域网监听端口。跨网收件码不能用来访问共享目录。参见[工作区权限](../REMOTE_WORKSPACE.md)。

## 相关测试

```sh
cargo test -p nekolattice-network connection_ticket
cargo test -p nekolattice-network iroh
```

[发现服务测试](../../../apps/desktop/src-tauri/src/discovery.rs)覆盖隐藏、改名和移除条目。多网卡选址和路由器的隔离策略要在相应网络里复现。
