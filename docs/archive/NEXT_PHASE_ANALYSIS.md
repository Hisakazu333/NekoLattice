# 为什么先做会话，再接入其他应用

这份笔记写于 NekoDrop 已能通过 TCP 传文件、准备接入应用数据的时候。当时的挑战是，一份会话导出可能包含账号信息，接收方不能只凭目录名就决定把它放进应用。

## 一份工作区片段经过哪些检查

**发送者是谁？** 当时的 `session.hello` 和 `session.ready` 已能协商临时密钥。要让接收方认出自己配对过的电脑，还需把设备 ID、指纹、会话 ID、临时公钥和握手摘要绑定在一起。文件分帧后，取消、断点、截断处理与完成校验仍要能工作。旧明文路径只保留普通收发兼容。见[会话与文件帧](../dev/PROTOCOL.md)。

**文件要写到哪里？** 资料包给接收方一个机会，先查看文件列表和权限，再决定是否导入。发送应用要知道哪些字段需要移除。接收应用要判断版本是否兼容、遇到冲突怎样选择、写过的文件还能不能撤回。桌面端只管理自己的暂存与导入区。见[资料包格式](../dev/BUNDLE_SPEC.md)。

**哪个本机程序发出了请求？** 同一台电脑上可能有多个应用。原方案把设备查询、查看状态、读取资料包、发送和申请导入分成不同权限。调用程序还需要重新查询动作结果，避免一次超时变成两次写入。应用自报的标识不能证明程序来源。见[本机接口](../dev/ADAPTER_SPEC.md)。

**换一条网络路径会怎样？** 当时提议在 iroh 双向流上复用文件清单、会话和分帧格式。直连失败时要说明原因，另行选择是否允许中继。n0 公共中继可见连接 IP 和时间，文件内容为密文。见[发现与传输](../dev/modules/DISCOVERY_AND_TRANSPORT.md)。

## 旧分支名的含义

旧稿列过四个工作名，分别是 `adapter/real-application-wiring`、`bridge/event-stream-contract`、`adapter/transaction-migration-contract` 和 `transport/iroh-spike`。它们指真实应用接入、事件订阅、导入迁移及跨网验证。不要依赖这些名字检出代码，实际进度见[功能状态](../product/STATUS.md)。

当时没有把账号存储、游戏联机、远程执行或手机界面列入这组工作。后来的[远程工作区](../dev/REMOTE_WORKSPACE.md)另有独立的目录和终端权限。

[完整原稿](https://github.com/Hisakazu333/NekoLattice/blob/664597e625d4a02571f3da28bce8c0bad22d0d81/docs/archive/NEXT_PHASE_ANALYSIS.md) · [早期版本设想](FUTURE_ITERATION_PLAN.md)
