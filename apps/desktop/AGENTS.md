# NekoLattice 桌面界面

- 界面照 `docs/prototypes/desktop-panel-a.html`（方向 A）实现：类名、标记结构和文案与原型一致，样式从原型原样移植到 `src/styles/lattice/*.css`。改界面先改原型或对照原型，不在客户端里另起一套视觉。
- 不再叠 Tailwind 的基础重置：原型的 CSS 自带重置，Tailwind 的 preflight 会把行内图标改成块级、和 `ring`、`grow` 等类名撞车。
- 结构按位置导航。左侧 `src/shell/Sidebar.tsx` 包含这台电脑、进行中、记录、设备、配对、常驻远程工作区及可用共享、AI 与应用、设置和收件开关。「算力与工具」仅在明确搜索时展示规划。右侧由 `Toolbar.tsx` 和 `src/pages/*` 组成。`src/prefs/*` 覆盖主区。来件确认、配对请求、普通收发和工作区上传下载进度归入「进行中」，历史归入「记录」。切换页面不能取消进行中的任务。
- 图标：16px 以下用线条图标 `Ic`，20px 以上的位置用 7×7 点阵图标 `Pix`；设备插画用 `Art`。图形数据在 `src/ui/iconData.ts` / `src/ui/artwork.ts`，从原型原样生成。数字、ID、地址、指纹用 Fragment Mono（`.mono`，随包打包，许可证在 `src/assets/fonts/`）。普通设备页可折叠指纹，配对和授权前展示完整分组，复制使用原始完整值。
- 只显示真实状态：原型里没有后端的位置（算力与工具、屏幕操控等）用原型自己的「规划中」样式，不放假数据、不放点了没反应的开关。
- 远程工作区的本机授权与对方授权分开显示。配对、发现、允许申请都不赋予权限。未授权不显示对方目录名，只读隐藏写操作。权限以目标端当前授权为准，不能只靠隐藏按钮。「设置 → 本机共享」内能逐设备撤权、查看记录，终端必须逐次同意且只能在独立容器里运行。详见 [工作区验证](../../docs/dev/REMOTE_WORKSPACE.md)。
- 拖文件到带 `data-device-drop-id` 的元素（侧栏在线设备、设备页投递区）会直接发给那台设备，由 `AppContext` 的原生拖放处理。
- macOS：侧栏顶行（`.lights`）和工具栏（`.toolbar`）是窗口拖动区，靠 `data-tauri-drag-region="deep"` 生效，WKWebView 不认 `-webkit-app-region`；按钮等可交互元素会拦住拖动，滚动区在拖动区之外。capability 必须保留 `core:window:allow-start-dragging`。`-webkit-app-region` 只给 Windows WebView2 用，拖动区会吞滚轮，滚动容器保持 no-drag。交通灯位置在 `tauri.conf.json` 对齐侧栏顶行。
- 颜色：底色、卡片、文字、选中项和主按钮用中性灰；蓝色只做信号（开着的开关、进度、焦点、链接、待处理数字、像素光晕）。
- 10 种语言（简体中文、繁體中文、English、日本語、한국어、Español、Français、Deutsch、Português (Brasil)、Русский）：
  - 界面文字一律经 `t()`，词条的键就是简体中文原文。词典在 `src/i18n/<语言>/`，按 `shell`、`pages`、`prefs`、`messages`、`host` 分文件；`host` 放宿主（Rust）返回的错误和状态句子。
  - 加一句文字，要在 9 个词典里都补上；漏了或占位符对不上，`test/i18n.test.mjs` 会报出是哪一句。
  - 有数量的句子用 `|` 分开单复数，俄语写三种形式。
  - 加一种语言：新建词典目录和同名汇总文件，再登记到 `src/i18n/index.ts`。从右往左写的语言（如阿拉伯语）还要先做镜像布局，现在不支持。
- 来件动作和结果使用真实对端与宿主状态。浏览器用例覆盖键盘、空状态、多语言与深浅色；原生拖放、文件选择、交通灯和双端收发在 Tauri 里验证。
