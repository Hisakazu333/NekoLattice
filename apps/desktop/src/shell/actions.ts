/* 页面和工具栏共用的操作：选文件发给某台设备、开关收件。只调用 AppContext 与宿主已有的命令。 */
import type { AppContextType } from "../context/appContextTypes";
import type { DeviceDto } from "../types";
import { invokeCommand } from "../tauri";
import { errorMessage } from "../context/helpers";

/** 打开系统的选择窗口，选完直接发给这台设备；取消选择什么都不做。 */
export async function pickAndSend(
  ctx: Pick<AppContextType, "sendDroppedPathsTo" | "setError" | "t">,
  device: DeviceDto,
  kind: "files" | "folders" = "files"
): Promise<boolean> {
  try {
    const paths = await (kind === "files"
      ? invokeCommand<string[]>("select_send_files", { title: ctx.t("选择要发送的文件") })
      : invokeCommand<string[]>("select_send_folders", { title: ctx.t("选择要发送的文件夹") }));
    if (!paths.length) return false;
    const result = await ctx.sendDroppedPathsTo(device, paths);
    return result === "queued" || result === "succeeded";
  } catch (error) {
    ctx.setError(errorMessage(error));
    return false;
  }
}

export async function toggleReceive(ctx: Pick<AppContextType, "receiveSession" | "startReceive" | "stopReceive">) {
  if (ctx.receiveSession) await ctx.stopReceive();
  else await ctx.startReceive();
}
