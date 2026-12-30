# 桌面端代码导读

[English](NEKODROP.en.md)

打开 [main.tsx](../../../apps/desktop/src/main.tsx) 看应用如何挂载，再到 [App.tsx](../../../apps/desktop/src/App.tsx) 看当前页面。设置覆盖在主区上，打开设置不会退出传输任务。

## 从用户操作找代码

| 操作 | 界面 | 下一步 |
| --- | --- | --- |
| 选设备、切页 | [侧栏](../../../apps/desktop/src/shell/Sidebar.tsx) | [导航与返回](../../../apps/desktop/src/shell/nav.tsx) |
| 搜索设备或文件 | [命令面板](../../../apps/desktop/src/shell/Palette.tsx) | [设备视图](../../../apps/desktop/src/shell/model.ts) |
| 配对或用收件码 | [配对页](../../../apps/desktop/src/pages/PairPage.tsx) | [连接状态](../../../apps/desktop/src/pages/link/)和[收件码解析](../../../apps/desktop/src/pages/pair/ticket.ts) |
| 发送文件、文字和资料包 | [设备投递区](../../../apps/desktop/src/pages/device/SendColumn.tsx) | [发送队列](../../../apps/desktop/src/context/send.ts)和[宿主命令](../../../apps/desktop/src-tauri/src/commands/send.rs) |
| 打开远程目录 | [共享列表](../../../apps/desktop/src/pages/RemotePage.tsx) | [共享探测](../../../apps/desktop/src/shell/remoteShares.ts)和[工作区](../../../apps/desktop/src/pages/workspace/) |
| 查看传输结果 | [记录](../../../apps/desktop/src/pages/HistoryPage.tsx) | [历史存储](../../../apps/desktop/src-tauri/src/transfer_history.rs) |
| 查看本机授权 | [AI 与应用](../../../apps/desktop/src/pages/AccessPage.tsx) | [授权操作](../../../apps/desktop/src/context/bridge.ts) |
| 调整收件和共享 | [设置](../../../apps/desktop/src/prefs/Prefs.tsx) | [配置存储](../../../apps/desktop/src-tauri/src/app_config.rs) |

## 进度为什么不能放在页面里

用户可以在上传时切到「记录」。React 会卸载工作区页面，但宿主还在读文件。页面只订阅[任务列表](../../../apps/desktop/src/context/copyMonitor.ts)，取消操作要带任务 ID 发给宿主。返回页面时从宿主取当前进度，不能把切页当成取消。

日常刷新也分两类。[AppContext](../../../apps/desktop/src/context/AppContext.tsx) 读取收件、待确认、配对和传输状态。[刷新间隔](../../../apps/desktop/src/refreshSchedule.ts)控制设备目录、历史和诊断查询。慢查询返回时要确认界面仍在等待同一份结果。

## 提交界面改动前

对照[原型](../../prototypes/README.md)，试一次键盘操作、取消、空列表、长文件名和小窗口。macOS 上只有可拖动的标题区允许拖动整个窗口。按钮和滚动容器要能接收点击与滚轮。原生行为在 `npm run tauri dev` 中检查。

旧文件名 `NEKODROP.md` 仅为保留链接。项目更名后仍使用原标识的地方见[升级说明](../BRAND_MIGRATION.md)。
