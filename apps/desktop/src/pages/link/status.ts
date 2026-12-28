/* 连线台画的是什么，用一句话说给读屏的人；引导页和配对页共用。 */
import type { FieldMode } from "../../ui/pixelField";

export const STAGE_STATUS: Record<FieldMode, string> = {
  folder: "文件夹", off: "收件已关", search: "正在找附近的设备…", found: "在附近 · 未配对", code: "核对两边的配对码",
  linked: "已配对", away: "离线", send: "正在传", wait: "等对方发过来", take: "正在接收", done: "已送达 · SHA-256 已校验",
  key: "等你贴上收件码", dial: "正在连对方"
};
