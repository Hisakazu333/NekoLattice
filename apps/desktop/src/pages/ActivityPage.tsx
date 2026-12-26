/* 「等你决定」只列需要点选的请求。正在传、刚完成和排队任务共用下面的传输列表，
   每行显示自己的状态，避免把暂停、失败或等待的任务也标成正在传。 */
import { useWorkspaceTasks } from "../context/workspaceTasks";
import { WorkspaceRunCard } from "./tasks/WorkspaceRunCard";
import { isPendingInboxBundle } from "../bundleState";
import { useAppContext } from "../context/AppContext";
import { isActiveTransfer, useDeviceViews } from "../shell/model";
import { useNav } from "../shell/nav";
import { Empty } from "../ui/lattice";
import { DONE_WINDOW_MS, senderView } from "./device/deviceData";
import { IncomingCard } from "./device/IncomingCard";
import { IncomingPairCard } from "./pair/IncomingPairCard";
import { BridgeActionCard, BridgeAuthCard, BundleCard } from "./tasks/DecideCards";
import { QueueRunCard, ReceivedRunCard, ReceiveRunCard, SendRunCard } from "./tasks/RunCards";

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
    sender && offer ? <IncomingCard key={`offer:${offer.decision_id}`} device={sender} receiving={null} inList /> : null,
    ctx.pendingPairingRequest ? <IncomingPairCard key={`pair:${ctx.pendingPairingRequest.decision_id}`} request={ctx.pendingPairingRequest} inList /> : null,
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
  const transfers = Number(showSend) + Number(showReceive) + Number(Boolean(showReceived))
    + copies.length + queued.length;

  if (decisions.length === 0 && transfers === 0) {
    const sub = ctx.receiveSession === null ? t("收件关着，别的设备现在发不过来。")
      : ctx.receivePolicy === "block_all" ? t("现在拒收所有来件。")
        : ctx.receivePolicy === "auto_accept_trusted" ? t("可信设备发来的会直接收下，进度显示在这里。")
          : t("设备发来文件时，会先在这里问你收不收。");
    return (
      <div className="page">
        <Empty
          icon="pulse"
          title={t("暂无传输")}
          sub={sub}
          action={ctx.trustedDevices.length > 0
            ? <button type="button" className="btn btn--primary" onClick={() => nav.setPaletteOpen(true, t("发送文件给"))}>{t("发送文件…")}</button>
            : <button type="button" className="btn btn--primary" onClick={() => nav.go("pair")}>{t("配对新设备")}</button>}
        />
      </div>
    );
  }

  return (
    <div className="page activity-page">
      {decisions.length > 0 && (
        <section>
          <h2 className="section-title">{t("等你决定")}<span className="count">{decisions.length}</span></h2>
          <div className="decide-grid">{decisions}</div>
        </section>
      )}
      {transfers > 0 && (
        <section>
          <h2 className="section-title">{t("传输")}<span className="count">{transfers}</span></h2>
          <div className="run-stack">
            {showSend && <SendRunCard />}
            {showReceive && <ReceiveRunCard />}
            {showReceived && report && completed && recentSender && (
              <ReceivedRunCard report={report} transfer={completed} sender={recentSender.name} />
            )}
            {copies.map(task => <WorkspaceRunCard key={task.id} task={task} />)}
            {queued.length > 0 && <QueueRunCard queued={queued} />}
          </div>
        </section>
      )}
    </div>
  );
}
