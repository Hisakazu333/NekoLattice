# NekoDrop 历史设计

这里收录项目更名前的设计。读旧代码时，NekoDrop 指桌面应用，NekoLink 指通信协议。查今天的功能请看[使用指南](../README.md)、[开发分支状态](../product/STATUS.md)和[协议参考](../dev/PROTOCOL.md)。

各篇保留了当时讨论的问题、数据格式和测试例子。文中的 **Original plan** 或 **Original design** 链接指向[重整前的原稿](https://github.com/Hisakazu333/NekoLattice/tree/664597e625d4a02571f3da28bce8c0bad22d0d81/docs/archive)，包含当时的代码片段和命令。旧路径和版本号可能已经失效。

## 桌面与版本规划

- [早期版本设想](FUTURE_ITERATION_PLAN.md)与[会话、资料包和应用接入的先后顺序](NEXT_PHASE_ANALYSIS.md)
- [三栏工作台](NEW_DESKTOP_DESIGN.md)与[八页控制台](superpowers/plans/2026-06-14-console-shell-redesign.md)，以及后来采用的[侧栏原型](../prototypes/README.md)
- [2026 年 10 月桌面审计](../dev/audit-2026-10-03.md)与[2026 年 6 月安装包测试记录](../testing/results/2026-06-12-830e4d8-codex.md)

## 2026 年 6 月 11 日 · 文件收发

| 当时的问题 | 设计 | 实现笔记 |
| --- | --- | --- |
| 文件还没发出去，为什么要等这么久？ | [扫描状态](superpowers/specs/2026-06-11-large-file-scan-status-design.md) | [清单生成与进度事件](superpowers/plans/2026-06-11-large-file-scan-status.md) |
| 已经收到一半的文件，还需要多少空间？ | [剩余字节数](superpowers/specs/2026-06-11-receive-space-preflight-design.md) | [接收前检查](superpowers/plans/2026-06-11-receive-space-preflight.md) |
| 打安装包之前需要检查什么？ | [路径、文件数、权限和窗口策略](superpowers/plans/2026-06-11-security-reliability-hardening.md) | [现在的测试矩阵](../testing/LARGE_FILE_TRANSFER_MATRIX.md) |

## 2026 年 6 月 14 日 · 会话与资料包

[第一版加密控制消息](superpowers/plans/2026-06-14-session-control-desktop-wiring.md)记录了只加密发送清单与接收决定的过渡方案。文件内容加密是后续加入的。

从发送端打包到接收端看到文件，可以按下面的顺序读。

1. [清单、摘要与权限](superpowers/plans/2026-06-14-nekolink-bundle-manifest.md)定义导出程序要写哪些文件。
2. [识别和暂存目录](superpowers/plans/2026-06-14-bundle-detection-staging.md)检查实际字节，[暂存生命周期](superpowers/plans/2026-06-14-bundle-staging-lifecycle.md)处理列出、过期和清理。
3. [传输服务的接收结果](superpowers/plans/2026-06-14-service-bundle-detected-event.md)说明普通文件和资料包如何共用接收流程。
4. [桌面端收到的字段](superpowers/plans/2026-06-14-desktop-bundle-receive-preview-report.md)、[完成后的预览](superpowers/plans/2026-06-14-ui-bundle-receive-preview.md)和[移除暂存副本](superpowers/plans/2026-06-14-desktop-bundle-staging-actions.md)记录最初的界面行为。

## 2026 年 6 月 14 日 · Local Bridge

- [请求和事件](superpowers/plans/2026-06-14-local-bridge-protocol.md)与[最初的宿主处理函数](superpowers/plans/2026-06-14-local-bridge-api-skeleton.md)
- [应用标识](superpowers/plans/2026-06-14-local-bridge-client-identity.md)、[审批状态](superpowers/plans/2026-06-14-local-bridge-auth-gate.md)和[权限申请](superpowers/plans/2026-06-14-local-bridge-authorization-scopes.md)
- [按 ID 查询一份资料包](superpowers/plans/2026-06-14-staged-bundle-detail.md)

要让应用连接现在的桌面端，请从[适配器示例](../examples/generic-adapter/README.md)开始。
