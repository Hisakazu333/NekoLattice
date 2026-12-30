# 从本机应用使用 NekoLattice

[English](OPENNEKO_ECOSYSTEM.en.md)

假设你维护一个笔记应用，想让用户把一个项目送到自己的另一台电脑。可以先导出一份文件夹，让用户用桌面端发送。如果还需要保留文件清单和导入记录，再考虑资料包和 Local Bridge。

## 让用户先试一份资料包

1. 对照[示例目录](../../bundle-samples/)和[资料包格式](../BUNDLE_SPEC.md)，选出可以离开本机的文件。排除登录凭据、缓存和本机私有路径。
2. 用[示例适配器](../../examples/generic-adapter/README.md)检查请求。想列出设备，先为这个客户端申请 `device.read`。读取设备列表和申请发送是两项权限。
3. 在桌面端批准 `bundle.send` 权限后，按[接口说明](../ADAPTER_SPEC.md)发送请求。获准的应用可以直接发起传输。收到回执后，用请求 ID 查询 `actions.results`，确认文件是否送达。
4. 接收端查看清单和导入计划，确认后再导入到指定区域。你的程序还要验证自己的数据版本，决定如何处理同名笔记，以及如何撤回这次写入。

本机应用无法通过这条接口获得远程工作区的终端。`client_id` 和 `app_kind` 由调用方填写，不能用来识别某个已签名的程序。涉及敏感操作前请读[本机授权限制](../SECURITY.md#local-bridge)。

## 其他项目的接入情况

| 名称 | 曾讨论的用途 | 还缺什么 |
| --- | --- | --- |
| NekoBuddy | 从手机分享面板发送文件 | 移动端文件权限、后台处理和两端互通 |
| NekoPapa | 在另一台电脑上执行用户指定的任务 | 资源限制、一次性授权、取消和结果取回 |
| OpenNeko | 让用户确认外部应用发起的操作 | 独立的 Agent 通道和可验证的调用方身份 |
| NekoState | 跨设备恢复应用状态 | 数据模型、版本迁移和写冲突处理 |

这些名称来自[早期集成设想](https://github.com/Hisakazu333/NekoLattice/blob/664597e625d4a02571f3da28bce8c0bad22d0d81/docs/dev/modules/OPENNEKO_ECOSYSTEM.md)。本仓库提供通用示例，尚未随桌面端分发这些项目的适配器。可用接口以[请求类型](../../../crates/nekolattice-protocol/src/bridge_request.rs)和[宿主分发代码](../../../apps/desktop/src-tauri/src/commands/local_bridge/dispatch.rs)为准。
