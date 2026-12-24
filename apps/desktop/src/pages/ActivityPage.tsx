/* 进行中：原来的「等你决定」和「正在运行」合成一页。
   上面是真实在等你的事（来件、配对请求、应用申请授权、应用想执行的动作、待导入的资料包），
   下面是正在发、正在收、排队等发的传输。都没有时按现在的来件规则说清楚接下来会发生什么，并给出能做的事。 */
import { useRef } from "react";
import { isPendingInboxBundle } from "../bundleState";
import { useAppContext } from "../context/AppContext";
import type { Translate } from "../i18n";
import { artFor, isActiveTransfer, osLabel, useDeviceViews, type DeviceView } from "../shell/model";
import { useNav } from "../shell/nav";
import type { PendingReceiveOfferDto } from "../types";
import { Empty } from "../ui/lattice";
import { DONE_WINDOW_MS, receivingFrom } from "./device/deviceData";
import { IncomingCard } from "./device/IncomingCard";
import { IncomingPairCard } from "./pair/IncomingPairCard";
import { BridgeActionCard, BridgeAuthCard, BundleCard } from "./tasks/DecideCards";
import { QueueRunCard, ReceiveRunCard, SendRunCard } from "./tasks/RunCards";

/** 发来东西的设备：可信设备用它的页面数据，没配对的就用来件里自报的名字和指纹 */
function senderView(devices: DeviceView[], offer: PendingReceiveOfferDto, t: Translate): DeviceView {
  const known = devices.find((item) => item.id === offer.sender_device_id);
  if (known) return known;
  return {
    id: offer.sender_device_id ?? `offer:${offer.transfer_id}`,
    name: offer.sender_device_name || t("未知设备"),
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
  const nav = useNav();
  const { t } = ctx;
  const devices = useDeviceViews(ctx);
  const offer = ctx.pendingReceiveOffer;
  const offerDevice = useRef<DeviceView | null>(null);
  const offered = useRef(new Set<string>());
  if (offer) {
    offerDevice.current = senderView(devices, offer, t);
    offered.current.add(offer.root_name);
  }
  // 接收后卡片留在这里显示进度和结果，直到它离开「正在接收 / 刚收完」
  const sender = offerDevice.current;
  const receivingOffer = sender ? receivingFrom(ctx, sender.id, offered.current) : null;
  const bundles = ctx.stagedBundles.filter(isPendingInboxBundle);
  const askingClient = ctx.localBridgeStatus?.pending_authorization_client ?? null;

  const decisions = [
    sender && (offer || receivingOffer) ? <IncomingCard key="offer" device={sender} receiving={receivingOffer} /> : null,
    ctx.pendingPairingRequest ? <IncomingPairCard key="pair" request={ctx.pendingPairingRequest} /> : null,
    askingClient ? <BridgeAuthCard key="auth" client={askingClient} /> : null,
    ...ctx.localBridgePendingActions.map((action) => <BridgeActionCard key={`act-${action.request_id}`} action={action} />),
    ...bundles.map((bundle) => <BundleCard key={`b-${bundle.bundle_id}`} bundle={bundle} />)
  ].filter(Boolean);

  const send = ctx.sendTransferStatus;
  const justSent = send?.phase === "completed" && Date.now() - send.updated_at_ms < DONE_WINDOW_MS;
  const showSend = justSent || isActiveTransfer(send);
  // 来件卡片已经在显示这次接收的进度，就不再重复一张
  const showReceive = isActiveTransfer(ctx.receiveTransferStatus) && !receivingOffer;
  const queued = ctx.sendQueue.filter((entry) => !entry.inFlight);
  const moving = showSend || showReceive || queued.length > 0;

  if (decisions.length === 0 && !moving) {
    const sub = ctx.receiveSession === null ? t("收件关着，别的设备现在发不过来。")
      : ctx.receivePolicy === "block_all" ? t("现在拒收所有来件。")
        : ctx.receivePolicy === "auto_accept_trusted" ? t("可信设备发来的会直接收下，进度显示在这里。")
          : t("设备发来文件时，会先在这里问你收不收。");
    return (
      <div className="page">
        <Empty
          icon="pulse"
          title={t("现在没有在传的东西")}
          sub={sub}
          action={ctx.trustedDevices.length > 0
            ? <button type="button" className="btn btn--primary" onClick={() => nav.setPaletteOpen(true, t("发送文件给"))}>{t("发送文件…")}</button>
            : <button type="button" className="btn btn--primary" onClick={() => nav.go("pair")}>{t("配对新设备")}</button>}
        />
      </div>
    );
  }

  return (
    <div className="page">
      {decisions.length > 0 && (
        <section>
          <h2 className="section-title">{t("等你决定")}<span className="count">{decisions.length}</span></h2>
          <div className="decide-grid">{decisions}</div>
        </section>
      )}
      {moving && (
        <section>
          <h2 className="section-title">{t("正在传")}</h2>
          <div className="run-stack">
            {showSend && <SendRunCard />}
            {showReceive && <ReceiveRunCard />}
            {queued.length > 0 && <QueueRunCard />}
          </div>
        </section>
      )}
    </div>
  );
}
