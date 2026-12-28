/* 把 AppContext 里的真实状态整理成引导要看的几件事；引导页和侧栏的进度用同一份。 */
import type { AppContextType } from "../../context/appContextTypes";
import type { TrustedDeviceDto } from "../../types";
import { buildDevices, unpairedNearby, type DeviceView } from "../../shell/model";
import { deliveredSincePairing, type GuideFacts } from "./guide";

/** 引导里跟哪一台走：在线的优先 */
export function guideFriend(devices: DeviceView[]): DeviceView | null {
  return devices.find((device) => device.online) ?? devices[0] ?? null;
}

export function guideFacts(
  ctx: AppContextType,
  peer: TrustedDeviceDto | null = guideFriend(buildDevices(ctx.trustedDevices, ctx.nearbyDevices))?.trusted ?? null
): GuideFacts {
  const receiving = ctx.receiveSession !== null;
  return {
    // 收件开着，文件夹就一定在
    folder: receiving || (ctx.snapshot?.receive_dir_ready ?? false),
    receiving,
    visible: ctx.snapshot?.discovery_enabled ?? true,
    found: Boolean(ctx.pendingPairingRequest || ctx.pairingTarget) || unpairedNearby(ctx.trustedDevices, ctx.nearbyDevices).length > 0,
    paired: peer !== null,
    sent: deliveredSincePairing(ctx.transfers, peer, "send"),
    got: deliveredSincePairing(ctx.transfers, peer, "receive")
  };
}
