# 桌面布局草案 · 三栏工作台

这份草案把选设备、发文件和看收件请求放在同一扇窗口里。希望解决的问题很具体。用户正在往一台电脑拖文件时，另一台电脑发来了配对请求，能否在不丢失发送目标的情况下处理它？

## 旧版布局

| 区域 | 组件草案 | 操作 |
| --- | --- | --- |
| 左栏 | `LeftSidebar.tsx` | 用窄导航条切换文件、设备、记录和设置。设备树分为附近和可信两组，显示平台与在线状态。 |
| 中栏 | `TransferZone.tsx` | 选择目标，拖入文件或文件夹，也可打开文件选择器。 |
| 右栏 | `ActivityInspector.tsx` | 显示当前速度、剩余时间、历史、重试和清理操作。 |
| 右侧抽屉 | `InboxDrawer.tsx` | 从通知图标打开，查看本机应用授权和暂存资料包，处理导入、拒绝等请求。 |

草案还在设备下方预留了 Agent、虚拟局域网和状态同步三个页签，打算显示工具权限、房间延迟或 NekoState 数据。这些页签只是当时的构想。

## 当时的样式

方案用 CSS Grid 分栏，Flexbox 排列行内图标与按钮。背景为 `#18181B`，分隔线为 `1px solid #27272A`，进度和选中状态用 `#0EA5E9`。各区域从 `AppContext.tsx` 读取同一份状态。原稿提到的概念图没有随仓库保存。

当前桌面端采用[侧栏和单页主区](../prototypes/README.md)。待确认的请求和传输进度集中在「进行中」。需要改界面时请查[桌面代码导读](../dev/modules/NEKODROP.md)。

[三栏草案原稿](https://github.com/Hisakazu333/NekoLattice/blob/664597e625d4a02571f3da28bce8c0bad22d0d81/docs/archive/NEW_DESKTOP_DESIGN.md) · [另一版控制台布局](superpowers/plans/2026-06-14-console-shell-redesign.md)
