/* 和附近的一台设备配对：选哪一台、正在等谁核对、两边该显示的配对码。引导页和配对页用同一份。 */
import { useEffect, useState } from "react";
import { useAppContext } from "../../context/AppContext";
import { artFor, unpairedNearby } from "../../shell/model";
import type { DeviceDto } from "../../types";
import type { StagePeer } from "./LinkStage";

export function usePairing(wanted: string | null = null) {
  const ctx = useAppContext();
  const [picked, setPicked] = useState<string | null>(wanted);
  const asking = ctx.pairingTarget !== null;

  const nearby = unpairedNearby(ctx.trustedDevices, ctx.nearbyDevices);
  // 核对期间锁定发起请求时的那台和那一组码。附近名单变化不能偷偷替换收件人。
  const target = ctx.pairingTarget ?? (picked ? nearby.find(device => device.id === picked) : nearby[0]) ?? null;
  // 对方先发来请求时，直接在连线台上核对；自己已经在等别人时先不打断
  const request = ctx.pendingPairingRequest;
  const incoming = request && !asking ? request : null;
  const from = incoming?.device_id ?? ctx.pairingTarget?.id ?? null;
  useEffect(() => { if (from) setPicked(from); }, [from]);

  const code = incoming ? incoming.pairing_code : asking ? target?.pairing_code ?? null : null;
  const peer: StagePeer | null = incoming
    ? { name: incoming.device_name, art: artFor(incoming.platform) }
    : target ? { name: target.name, art: artFor(target.platform) } : null;

  const ask = async (device: DeviceDto) => {
    setPicked(device.id);
    await ctx.requestPairing(device);
  };

  return { picked: from ?? picked, setPicked, asking, ask, nearby, target, code, peer, incoming };
}
