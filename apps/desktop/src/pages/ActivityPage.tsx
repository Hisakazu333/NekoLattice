/* 进行中：原来的「等你决定」和「正在运行」合成一页。
   上面是真实在等你的事（来件、配对请求、应用申请授权、应用想执行的动作、待导入的资料包），
   下面是正在发、正在收、排队等发的传输。都没有时按现在的来件规则说清楚接下来会发生什么，并给出能做的事。 */
import { useWorkspaceTasks } from "../context/workspaceTasks";
import { liveCopy } from "./workspace/copy";
import { WorkspaceRunCard } from "./tasks/WorkspaceRunCard";
import { isPendingInboxBundle } from "../bundleState";
import { useAppContext } from "../context/AppContext";
import type { Translate } from "../i18n";
import { artFor, isActiveTransfer, osLabel, useDeviceViews, type DeviceView } from "../shell/model";
import { useNav } from "../shell/nav";
import type { PendingReceiveOfferDto, ReceiveReportDto } from "../types";
import { Empty } from "../ui/lattice";
import { DONE_WINDOW_MS } from "./device/deviceData";
import { IncomingCard } from "./device/IncomingCard";
import { IncomingPairCard } from "./pair/IncomingPairCard";
import { BridgeActionCard, BridgeAuthCard, BundleCard } from "./tasks/DecideCards";
import { QueueRunCard, ReceiveRunCard, SendRunCard } from "./tasks/RunCards";

/** 发来东西的设备：可信设备用它的页面数据，没配对的就用来件里自报的名字和指纹 */
function senderView(devices: DeviceView[], offer: PendingReceiveOfferDto | ReceiveReportDto, t: Translate): DeviceView {
  const known = offer.security_mode === "authenticated_encrypted_session"
    && devices.find((item) => item.id === offer.sender_device_id);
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
  const sender = offer ? senderView(devices, offer, t) : null;
  const report = ctx.receiveReport;
  const completed = report && ctx.transfers.find(item => item.id === report.history_id);
  const recentSender = completed && Date.now() - completed.updated_at_ms < DONE_WINDOW_MS
    ? senderView(devices, report, t) : null;
  const bundles = ctx.stagedBundles.filter(isPendingInboxBundle);
  const askingClient = ctx.localBridgeStatus?.pending_authorization ?? null;

  const decisions = [
    sender && offer ? <IncomingCard key={`offer:${offer.decision_id}`} device={sender} receiving={null} /> : null,
    ctx.pendingPairingRequest ? <IncomingPairCard key={`pair:${ctx.pendingPairingRequest.decision_id}`} request={ctx.pendingPairingRequest} /> : null,
    askingClient ? <BridgeAuthCard key={`auth:${askingClient.decision_id}`} request={askingClient} showAccess /> : null,
    ...ctx.localBridgePendingActions.map((action) => <BridgeActionCard key={JSON.stringify([action.client_id, action.client_app_kind, action.request_id, action.requested_at_ms])} action={action} />),
    ...bundles.map((bundle) => <BundleCard key={`b-${bundle.bundle_id}`} bundle={bundle} />)
  ].filter(Boolean);

  const send = ctx.sendTransferStatus;
  const justSent = send?.phase === "completed" && Date.now() - send.updated_at_ms < DONE_WINDOW_MS;
  const showSend = justSent || isActiveTransfer(send);
  const showReceive = !offer && isActiveTransfer(ctx.receiveTransferStatus)
    && ctx.receiveTransferStatus.phase !== "awaiting_approval";
  const showReceived = !offer && !showReceive && recentSender && ctx.receiveTransferStatus?.phase === "completed"
    && ctx.receiveTransferStatus.root_name === report?.root_name;
  const queued = ctx.sendQueue.filter((entry) => !entry.inFlight);
  const copies = useWorkspaceTasks();
  const copying = copies.some(liveCopy);
  const moving = showSend || showReceive || showReceived || queued.length > 0 || copies.length > 0;
  const groupTitle = showReceive || isActiveTransfer(send) ? "正在传" : copying ? "传输"
    : queued.length ? "排队等发" : copies.some(row => row.state === "failed" || row.state === "cancelled") ? "传输" : "完成";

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
          {decisions.length > 0 && <h2 className="section-title">{t(groupTitle)}</h2>}
          <div className="run-stack">
            {showSend && <SendRunCard />}
            {showReceive && <ReceiveRunCard />}
            {showReceived && recentSender && <IncomingCard device={recentSender} receiving={null} />}
            {copies.map(task => <WorkspaceRunCard key={task.id} task={task} />)}
            {queued.length > 0 && <QueueRunCard />}
          </div>
        </section>
      )}
    </div>
  );
}
