/* 原型 runningPage()：「正在运行」。正在发的、正在收的、排队等发的，全部来自 AppContext 的真实状态。
   算力任务还没有后端，这里不放示例。 */
import { useAppContext } from "../context/AppContext";
import type { AppContextType } from "../context/appContextTypes";
import { fmt, isActiveTransfer, trustedName } from "../shell/model";
import { useNav } from "../shell/nav";
import { progressPercent } from "../transferProgress";
import { Ic, Thumb } from "../ui/icons";
import { Empty, cx } from "../ui/lattice";
import { DONE_WINDOW_MS, isOk, sendingTarget } from "./device/deviceData";
import { SendNums } from "./device/SendColumn";

/** 设备 id 换成名字：可信设备用备注名，附近的用它自报的名字 */
function deviceName(ctx: AppContextType, id: string | null): string {
  if (!id) return ctx.t("收件码");
  const trusted = ctx.trustedDevices.find((item) => item.device_id === id);
  if (trusted) return trustedName(trusted);
  return ctx.nearbyDevices.find((item) => item.id === id)?.name ?? ctx.t("对方");
}

export function RunningPage() {
  const ctx = useAppContext();
  const { t } = ctx;
  const send = ctx.sendTransferStatus;
  const justDone = send?.phase === "completed" && Date.now() - send.updated_at_ms < DONE_WINDOW_MS;
  const showSend = justDone || isActiveTransfer(send);
  const receiving = isActiveTransfer(ctx.receiveTransferStatus);
  const queued = ctx.sendQueue.filter((entry) => !entry.inFlight);

  if (!showSend && !receiving && queued.length === 0) {
    return <div className="page"><Empty icon="pulse" title={t("没有正在运行的任务")} /></div>;
  }
  return (
    <div className="page">
      <div className="run-stack">
        {showSend && <SendRunCard />}
        {receiving && <ReceiveRunCard />}
        {queued.length > 0 && <QueueRunCard />}
      </div>
    </div>
  );
}

function SendRunCard() {
  const ctx = useAppContext();
  const { t } = ctx;
  const status = ctx.sendTransferStatus;
  if (!status) return null;
  const done = status.phase === "completed";
  const running = ctx.sendQueue.find((entry) => entry.inFlight);
  const to = running && running.kind === "code" ? t("收件码") : deviceName(ctx, sendingTarget(ctx));
  const name = status.root_name?.trim() || t("文件");
  const pct = done ? 100 : progressPercent(status);
  return (
    <div className="card" id="xferCard">
      <div className="card-h">
        <h2>{t(done ? "刚刚送达" : "正在传")}</h2>
        {!done && (
          <div className="confirm-actions">
            <button type="button" className="btn btn--plain" onClick={() => void ctx.pauseCurrentTransfer()}>{t("暂停")}</button>
            <button type="button" className="btn btn--plain" disabled={ctx.busy === "cancel-transfer"} onClick={() => void ctx.cancelCurrentTransfer("send")}>{t("取消")}</button>
          </div>
        )}
      </div>
      <div className="xfer">
        <Thumb name={name} />
        <div style={{ minWidth: 0 }}>
          <div className="xfer-name"><strong>{name}</strong><span>{t("发给 {name}", { name: to })}</span></div>
          <div className={cx("bar", done && "is-done")}><i style={{ width: `${pct}%` }} /></div>
          <div className="nums">
            {done ? (
              <>
                <span className="ok-text"><Ic name="checkCircle" size="xs" />{t("已送达 · SHA-256 已校验")}</span>
                <span>{fmt(status.total_bytes)}</span>
              </>
            ) : <SendNums status={status} pct={pct} />}
          </div>
        </div>
        <span />
      </div>
    </div>
  );
}

function ReceiveRunCard() {
  const ctx = useAppContext();
  const { t } = ctx;
  const status = ctx.receiveTransferStatus;
  if (!status) return null;
  const root = status.root_name ?? "";
  const record = ctx.transfers.find((item) => item.direction === "receive" && item.root_name === root && !isOk(item.status));
  const from = record ? deviceName(ctx, record.peer_device_id) : t("对方");
  const pct = progressPercent(status);
  return (
    <div className="card">
      <div className="card-h">
        <h2>{t("正在接收")}</h2>
        <button type="button" className="btn btn--plain" disabled={ctx.busy === "cancel-transfer"} onClick={() => void ctx.cancelCurrentTransfer("receive")}>{t("取消")}</button>
      </div>
      <div className="xfer">
        <Thumb name={root || "a.zip"} />
        <div style={{ minWidth: 0 }}>
          <div className="xfer-name"><strong>{root || t("文件")}</strong><span>{t("来自 {name}", { name: from })}</span></div>
          <div className="bar"><i style={{ width: `${pct}%` }} /></div>
          <div className="nums">
            <span><b>{pct}%</b></span>
            <span>{status.total_bytes > 0 ? `${fmt(status.bytes_transferred)} / ${fmt(status.total_bytes)}` : fmt(status.bytes_transferred)}</span>
            {status.phase === "verifying" && <span>{t("正在校验…")}</span>}
          </div>
        </div>
        <span />
      </div>
    </div>
  );
}

function QueueRunCard() {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const queued = ctx.sendQueue.filter((entry) => !entry.inFlight);
  return (
    <div className="card">
      <div className="card-h">
        <h2>{t("排队等发")}<span className="count">{queued.length}</span></h2>
        {queued.length > 1 && <button type="button" className="btn btn--plain" onClick={() => ctx.clearSendQueue()}>{t("全部移除")}</button>}
      </div>
      {queued.map((entry) => (
        <div className="list-row" key={entry.id}>
          <Thumb name={entry.label} size="sm" />
          <div style={{ minWidth: 0 }}>
            <span className="t">{entry.label}</span>
            <span className="m">
              {t("发给 {name}", { name: entry.kind === "device" ? deviceName(ctx, entry.target) : t("收件码") })}
              {" · "}
              {entry.paused ? t("已暂停") : entry.retryOf ? t("失败后重试") : t("等前一个传输结束")}
            </span>
          </div>
          <div className="confirm-actions">
            <button
              type="button"
              className="btn btn--plain"
              onClick={() => {
                ctx.cancelQueuedSend(entry.id);
                nav.toast(t("已从队列移除「{name}」", { name: entry.label }), { icon: "info" });
              }}
            >
              {t("移除")}
            </button>
            {entry.paused && <button type="button" className="btn" onClick={() => ctx.resumeQueuedSendById(entry.id)}>{t("继续")}</button>}
          </div>
        </div>
      ))}
    </div>
  );
}
