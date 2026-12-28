/* 进行中页面里的传输卡片：正在发、正在收、排队等发，全部来自 AppContext 的真实状态。
   发送可以暂停 / 取消，接收可以取消，排队的可以移除，暂停的可以继续。 */
import { useAppContext } from "../../context/AppContext";
import type { AppContextType } from "../../context/appContextTypes";
import { fmt, trustedName } from "../../shell/model";
import { useNav } from "../../shell/nav";
import { progressPercent } from "../../transferProgress";
import { Ic, Thumb } from "../../ui/icons";
import { cx } from "../../ui/lattice";
import type { ReceiveReportDto, TransferDto } from "../../types";
import { sendingTarget, shortDir } from "../device/deviceData";
import { ReceivedActions } from "./ReceivedActions";
import { SecurityLabel } from "./transferMenu";
import { SendNums } from "../device/SendColumn";

/** 设备 id 换成名字：可信设备用备注名，附近的用它自报的名字 */
function deviceName(ctx: AppContextType, id: string | null): string {
  if (!id) return ctx.t("收件码");
  const trusted = ctx.trustedDevices.find((item) => item.device_id === id);
  if (trusted) return trustedName(trusted);
  return ctx.nearbyDevices.find((item) => item.id === id)?.name ?? ctx.t("对方");
}

export function SendRunCard() {
  const ctx = useAppContext();
  const { t } = ctx;
  const status = ctx.sendTransferStatus;
  if (!status) return null;
  const done = status.phase === "completed";
  const to = ctx.sendTargetId === undefined ? t("对方") : deviceName(ctx, sendingTarget(ctx));
  const name = status.root_name?.trim() || t("文件");
  const pct = done ? 100 : progressPercent(status);
  return (
    <div className="card" id="xferCard">
      <div className="card-h">
        <h2>{t(done ? "刚刚送达" : "正在传")}</h2>
        {!done && (
          <div className="confirm-actions">
            {ctx.canPauseSend && <button type="button" className="btn btn--plain" disabled={ctx.busy === "cancel-transfer"} onClick={() => void ctx.pauseCurrentTransfer()}>{t("暂停")}</button>}
            <button type="button" className="btn btn--plain" disabled={ctx.busy === "cancel-transfer"} onClick={() => void ctx.cancelCurrentTransfer("send")}>{t("取消")}</button>
          </div>
        )}
      </div>
      <div className="xfer">
        <Thumb name={name} />
        <div style={{ minWidth: 0 }}>
          <div className="xfer-name"><strong dir="auto" title={name}>{name}</strong><span>{t("发给 {name}", { name: to })}</span></div>
          <div className={cx("bar", done && "is-done")} role="progressbar" aria-label={name} aria-valuenow={pct}>
            <i style={{ width: `${pct}%` }} />
          </div>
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

export function ReceiveRunCard() {
  const ctx = useAppContext();
  const { t } = ctx;
  const status = ctx.receiveTransferStatus;
  if (!status) return null;
  const root = status.root_name || status.current_file || "";
  const source = status.receive;
  const trusted = ctx.trustedDevices.find(item => item.device_id === source?.sender_device_id);
  const host = source?.host === "iroh" ? t("跨网") : source?.host;
  const from = trusted ? trustedName(trusted) : source?.sender_device_name || host || t("对方");
  const pct = progressPercent(status);
  return (
    <div className="card">
      <div className="card-h">
        <h2>{t("正在接收")}</h2>
        <button type="button" className="btn btn--plain" disabled={!source || ctx.busy === "cancel-transfer"} onClick={() => void ctx.cancelCurrentTransfer("receive")}>{t("取消")}</button>
      </div>
      <div className="xfer">
        <Thumb name={root} group={status.file_count > 1} />
        <div style={{ minWidth: 0 }}>
          <div className="xfer-name"><strong dir="auto" title={root}>{root || t("文件")}</strong><span>{t("来自 {name}", { name: from })}</span></div>
          <div className="bar" role="progressbar" aria-label={root || t("文件")} aria-valuenow={pct}>
            <i style={{ width: `${pct}%` }} />
          </div>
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

export function ReceivedRunCard({ report, transfer, sender }: {
  report: ReceiveReportDto;
  transfer: TransferDto;
  sender: string;
}) {
  const { t, receiveDir } = useAppContext();
  const name = report.file_count > 1
    ? t("{name} 等 {n} 项", { name: report.root_name, n: report.file_count }) : report.root_name;
  const folder = shortDir(transfer.receive_dir || receiveDir);
  return (
    <div className="card">
      <div className="card-h">
        <h2>{t("已收到")}</h2>
        <ReceivedActions item={transfer} compact />
      </div>
      <div className="xfer">
        <Thumb name={name} group={report.file_count > 1} />
        <div style={{ minWidth: 0 }}>
          <div className="xfer-name"><strong dir="auto" title={name}>{name}</strong><span>{t("来自 {name}", { name: sender })}</span></div>
          <div className="bar is-done"><i style={{ width: "100%" }} /></div>
          <div className="nums">
            {report.verified && <span className="ok-text" title={t("已收到 · SHA-256 已校验")}><Ic name="checkCircle" size="xs" />{t("已校验")}</span>}
            <span>{fmt(transfer.total_bytes)}</span>
            <SecurityLabel transfer={transfer} />
            <span>{t("存在 {dir}", { dir: folder })}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export function QueueRunCard({ queued }: { queued: AppContextType["sendQueue"] }) {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  return (
    <div className="card">
      {queued.length > 1 && (
        <div className="card-h">
          <h2>{t("排队等发")}<span className="count">{queued.length}</span></h2>
          <button type="button" className="btn btn--plain" onClick={() => ctx.clearSendQueue()}>{t("全部移除")}</button>
        </div>
      )}
      {queued.map((entry) => (
        <div className="list-row" key={entry.id}>
          <Thumb name={entry.label} size="sm" />
          <div style={{ minWidth: 0 }}>
            <span className="t" title={entry.label}>{entry.label}</span>
            <span className="m">
              {t("发给 {name}", { name: entry.kind === "device" ? deviceName(ctx, entry.target) : t("收件码") })}
              {" · "}
              {entry.paused ? t("已暂停") : entry.retryOf ? t("失败后重试") : t(queued.length === 1 ? "排队等发" : "等前一个传输结束")}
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
