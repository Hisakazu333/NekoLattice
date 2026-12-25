/* 把 AppContext 里的真实状态整理成引导要看的几件事；引导页和侧栏的进度用同一份。 */
import type { AppContextType } from "../../context/appContextTypes";
import type { TrustedDeviceDto } from "../../types";
import { unpairedNearby } from "../../shell/model";
import { deliveredSincePairing, type GuideFacts } from "./guide";

export function guideFacts(ctx: AppContextType, peer: TrustedDeviceDto | null = ctx.trustedDevices[0] ?? null): GuideFacts {
  return {
    receiving: ctx.receiveSession !== null,
    visible: ctx.snapshot?.discovery_enabled ?? true,
    found: Boolean(ctx.pendingPairingRequest || ctx.pairingTarget) || unpairedNearby(ctx.trustedDevices, ctx.nearbyDevices).length > 0,
    paired: peer !== null,
    sent: deliveredSincePairing(ctx.transfers, peer)
  };
}
