/* 原型 activityPage()：「等你决定」。只列真实在等你的东西：来件、配对请求、应用申请授权、
   应用想执行的动作、收到待导入的资料包。都没有时显示空状态。 */
import { useRef } from "react";
import { isPendingInboxBundle } from "../bundleState";
import { useAppContext } from "../context/AppContext";
import { artFor, osLabel, useDeviceViews, type DeviceView } from "../shell/model";
import type { PendingReceiveOfferDto } from "../types";
import { Empty } from "../ui/lattice";
import { receivingFrom } from "./device/deviceData";
import { IncomingCard } from "./device/IncomingCard";
import { IncomingPairCard } from "./pair/IncomingPairCard";
import { BridgeActionCard, BridgeAuthCard, BundleCard } from "./tasks/DecideCards";

/** 发来东西的设备：可信设备用它的页面数据，没配对的就用来件里自报的名字和指纹 */
function senderView(devices: DeviceView[], offer: PendingReceiveOfferDto): DeviceView {
  const known = devices.find((item) => item.id === offer.sender_device_id);
  if (known) return known;
  return {
    id: offer.sender_device_id ?? `offer:${offer.transfer_id}`,
    name: offer.sender_device_name || "未知设备",
    art: artFor(""),
    os: osLabel(""),
    online: true,
    trusted: null,
    nearby: null,
    host: "",
    port: 0,
    fingerprint: offer.sender_public_key_fingerprint ?? "",
    lastSeenMs: 0
  };
}

export function ActivityPage() {
  const ctx = useAppContext();
  const { t } = ctx;
  const devices = useDeviceViews(ctx);
  const offer = ctx.pendingReceiveOffer;
  const offerDevice = useRef<DeviceView | null>(null);
  const offered = useRef(new Set<string>());
  if (offer) {
    offerDevice.current = senderView(devices, offer);
    offered.current.add(offer.root_name);
  }
  // 接收后卡片留在这里显示进度和结果，直到它离开「正在接收 / 刚收完」
  const sender = offerDevice.current;
  const receiving = sender ? receivingFrom(ctx, sender.id, offered.current) : null;
  const bundles = ctx.stagedBundles.filter(isPendingInboxBundle);
  const askingClient = ctx.localBridgeStatus?.pending_authorization_client ?? null;

  const cards = [
    sender && (offer || receiving) ? <IncomingCard key="offer" device={sender} receiving={receiving} /> : null,
    ctx.pendingPairingRequest ? <IncomingPairCard key="pair" request={ctx.pendingPairingRequest} /> : null,
    askingClient ? <BridgeAuthCard key="auth" client={askingClient} /> : null,
    ...ctx.localBridgePendingActions.map((action) => <BridgeActionCard key={`act-${action.request_id}`} action={action} />),
    ...bundles.map((bundle) => <BundleCard key={`b-${bundle.bundle_id}`} bundle={bundle} />)
  ].filter(Boolean);

  return (
    <div className="page">
      <h2 className="section-title">{t("等你决定")}</h2>
      {cards.length === 0
        ? <Empty icon="inbox" title={t("没有等你决定的事")} />
        : <div className="grid2" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))", alignItems: "start" }}>{cards}</div>}
    </div>
  );
}
