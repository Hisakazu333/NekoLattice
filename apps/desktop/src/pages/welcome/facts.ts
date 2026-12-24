/* 把 AppContext 里的真实状态整理成引导要看的几件事；引导页和侧栏的进度用同一份。 */
import type { AppContextType } from "../../context/appContextTypes";
import { unpairedNearby } from "../../shell/model";
import { isOk } from "../device/deviceData";
import type { GuideFacts } from "./guide";

export function guideFacts(ctx: AppContextType): GuideFacts {
  return {
    receiving: ctx.receiveSession !== null,
    visible: ctx.snapshot?.discovery_enabled ?? true,
    found: Boolean(ctx.pendingPairingRequest) || unpairedNearby(ctx.trustedDevices, ctx.nearbyDevices).length > 0,
    paired: ctx.trustedDevices.length > 0,
    sent: ctx.transfers.some((item) => item.direction === "send" && isOk(item.status))
  };
}
