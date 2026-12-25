import type { AppContextType } from "../context/appContextTypes";
import { pinRecipient } from "../context/sendDraft";
import type { DeviceDto } from "../types";

/** File selection never submits. The pairing shown here must still match when the user confirms. */
export function pickForDraft(
  ctx: Pick<AppContextType, "composer" | "trustedDevices" | "setError">,
  device: DeviceDto,
  kind: "files" | "folders" = "files"
) {
  const recipient = pinRecipient(device, ctx.trustedDevices);
  if (!recipient) {
    ctx.setError("设备身份已变更，已停止发送");
    return;
  }
  return ctx.composer.pick(kind, { recipient });
}

export async function toggleReceive(ctx: Pick<AppContextType, "receiveSession" | "startReceive" | "stopReceive">) {
  if (ctx.receiveSession) await ctx.stopReceive();
  else await ctx.startReceive();
}
