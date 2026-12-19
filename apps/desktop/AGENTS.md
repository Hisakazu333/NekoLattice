# NekoLattice 桌面界面

- 界面照 `docs/prototypes/desktop-panel-a.html`（方向 A）实现：类名、标记结构和文案与原型一致，样式从原型原样移植到 `src/styles/lattice/*.css`。改界面先改原型或对照原型，不在客户端里另起一套视觉。
- 不再叠 Tailwind 的基础重置：原型的 CSS 自带重置，Tailwind 的 preflight 会把行内图标改成块级、和 `ring`、`grow` 等类名撞车。
- 结构：左侧侧栏（`src/shell/Sidebar.tsx`）按位置导航——这台电脑、任务（等你决定 / 正在运行 / 记录）、设备（可信设备 + 在附近未配对）、共享位置、能力、接入、设置，底部是收件开关；右侧是工具栏（`Toolbar.tsx`：后退、标题、⌘K 命令面板、发送）和当前页面（`src/pages/*`）。设置是盖在主区上的一页（`src/prefs/*`），不另开窗口。
- 图标：16px 以下用线条图标 `Ic`，20px 以上的位置用 7×7 点阵图标 `Pix`；设备插画用 `Art`。图形数据在 `src/ui/iconData.ts` / `src/ui/artwork.ts`，从原型原样生成。数字、ID、地址、指纹用 Fragment Mono（`.mono`，随包打包，许可证在 `src/assets/fonts/`）。
- 只显示真实状态：原型里没有后端的位置（算力与工具、屏幕操控、按设备分级的共享等）用原型自己的「规划中」样式，不放假数据、不放点了没反应的开关。
- 拖文件到带 `data-device-drop-id` 的元素（侧栏在线设备、设备页投递区）会直接发给那台设备，由 `AppContext` 的原生拖放处理。
- macOS：侧栏顶行和工具栏是窗口拖动区，里面的按钮和滚动区必须 no-drag（拖动区会吞滚轮）；交通灯位置在 `tauri.conf.json` 对齐侧栏顶行。
- 三语（简体中文 / 繁體中文 / English）：界面文字一律经 `t()`，词条在 `src/i18n`。
- 来件动作和结果使用真实对端与宿主状态。浏览器用例覆盖键盘、空状态、多语言与深浅色；原生拖放、文件选择、交通灯和双端收发在 Tauri 里验证。
