import { Px, type PixelIconComponent } from "./ui/pixelIcon";
import type { ComposerMode } from "./context/helpers";

export type StudioModuleGroup = "core" | "extension" | "system";
export type StudioDestinationMode = Exclude<ComposerMode, "overview" | "home" | "receive">;

export interface StudioModuleDefinition {
  mode: StudioDestinationMode;
  group: StudioModuleGroup;
  label: string;
  shortLabel: string;
  description: string;
  shortcut: string;
  icon: PixelIconComponent;
  experimental?: boolean;
}

export const STUDIO_GROUP_LABELS: Record<StudioModuleGroup, string> = {
  core: "核心传输",
  extension: "扩展能力",
  system: "系统"
};

/**
 * 声明式工作区模块注册表。
 * 后续新增 NekoLink 真实能力模块时直接在此注册，无需改写外壳骨架。
 */
export const STUDIO_MODULES: readonly StudioModuleDefinition[] = [
  {
    mode: "send",
    group: "core",
    label: "速传工作台",
    shortLabel: "速传",
    description: "拖放文件、设备直发、文本快送与资料包打包",
    shortcut: "⌘1",
    icon: Px.swap
  },
  {
    mode: "devices",
    group: "core",
    label: "设备与信任",
    shortLabel: "设备",
    description: "局域网发现、配对授权与可信设备管理",
    shortcut: "⌘2",
    icon: Px.computer
  },
  {
    mode: "transfers",
    group: "core",
    label: "传输记录",
    shortLabel: "历史",
    description: "传输历史、安全模式、校验与续传恢复",
    shortcut: "⌘3",
    icon: Px.history
  },
  {
    mode: "remote",
    group: "extension",
    label: "远程工作区",
    shortLabel: "工作区",
    description: "已配对设备的远程文件编辑与系统 Shell",
    shortcut: "⌘4",
    icon: Px.folderOpen,
    experimental: true
  },
  {
    mode: "settings",
    group: "system",
    label: "偏好与本机桥",
    shortLabel: "设置",
    description: "收件目录、跨网通道、外观与 Local Bridge",
    shortcut: "⌘5",
    icon: Px.settings
  }
];

export function getModulesByGroup(group: StudioModuleGroup): StudioModuleDefinition[] {
  return STUDIO_MODULES.filter((item) => item.group === group);
}
