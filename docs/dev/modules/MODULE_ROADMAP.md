# 从哪个模块开始改

[English](MODULE_ROADMAP.en.md) · [路线图](../../product/ROADMAP.md)列出产品问题。这里选出可以单独提交补丁的几处代码。动手前先查[开放的 Issue](https://github.com/Hisakazu333/NekoLattice/issues)，确认没有人在做同一件事。

## 多网卡选址

[`first_ip_addr`](../../../apps/desktop/src-tauri/src/discovery.rs) 取解析结果中的第一个 IPv4 地址。电脑同时连接 Wi-Fi、网线和 VPN 时，第一项可能无法从对端访问。先记录一组脱敏的接口、候选地址和对端可达性。修改选址时，给无 IPv4、地址变动和同名设备各留一个用例。避免把探测到的主机直接写进信任列表。

## 大目录传输

从[传输服务测试](../../../crates/nekolattice-service/src/tests/transfer.rs)找一个接近的用例。准备同名文件、部分写入的临时文件以及一份发送后修改过的源文件，记录两端会保留什么。校验结果要能区分「网络断开」和「目标已存在」。跨平台记录使用[大文件矩阵](../../testing/LARGE_FILE_TRANSFER_MATRIX.md)。

## 远程工作区

两个值得复测的时刻是最后一块已写入但回执丢失，以及撤销权限时仍有任务在排队。先读[请求与响应类型](../../../crates/nekolattice-protocol/src/workspace.rs)，再对照[界面任务测试](../../../apps/desktop/test/workspaceTasks.test.mjs)和[双机步骤](../../testing/REMOTE_WORKSPACE.md)。应用重启后的恢复仍需设计，不能复用已经失效的授权。

## 本机应用身份

[当前匹配规则](../../../apps/desktop/src-tauri/src/commands/local_bridge/matching.rs)使用调用方自报的信息。准备引入可验证身份时，先写清首次注册、应用更新、密钥丢失和撤销后重新申请四种情况。现有的[示例适配器](../../examples/generic-adapter/README.md)应能收到明确的拒绝原因。

## 协议兼容性

更改 [`Envelope`](../../../crates/nekolattice-protocol/src/envelope.rs) 或收件码前，先保存一份不含个人信息的旧版样例，写一个只读旧样例的测试。若旧端无法理解新字段，说明请求会在哪里被拒绝、会不会留下文件。格式和兼容标识见[协议](../PROTOCOL.md)和[更名记录](../BRAND_MIGRATION.md)。

早期的 [v0.5 到 v2.0 模块设想](https://github.com/Hisakazu333/NekoLattice/blob/664597e625d4a02571f3da28bce8c0bad22d0d81/docs/dev/modules/MODULE_ROADMAP.md)保留了当时的取舍。实际发布版本见 [Releases](https://github.com/Hisakazu333/NekoLattice/releases)。
