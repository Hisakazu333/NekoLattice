/* 原型 offerCard()：这台设备发来的东西。等你决定时列出文件和对方指纹，接收 / 拒绝走 respondReceiveOffer；
   接收中显示进度；刚收完显示校验结果和「打开文件夹」；拒绝后留一行结果。 */
import { useState } from "react";
import { useAppContext } from "../../context/AppContext";
import { lastPathSegment } from "../../context/helpers";
import { fmt, groupFingerprint, type DeviceView } from "../../shell/model";
import { progressPercent } from "../../transferProgress";
import type { PendingReceiveOfferDto, TransferStatusDto } from "../../types";
import { Ic, Thumb } from "../../ui/icons";
import { useJust } from "../../ui/lattice";
import { SecurityLabel } from "../tasks/transferMenu";
import { DONE_WINDOW_MS, sameFingerprint, shortDir } from "./deviceData";

const PREVIEW = 4;

export function IncomingCard({ device, receiving }: { device: DeviceView; receiving: TransferStatusDto | null }) {
  const ctx = useAppContext();
  const { t } = ctx;
  const [declined, setDeclined] = useState<{ root: string; count: number } | null>(null);
  const pending = ctx.pendingReceiveOffer;
  const latest = ctx.receiveReport;
  const offer = pending && (pending.sender_device_id ?? `offer:${pending.transfer_id}`) === device.id ? pending : null;
  const report = latest && (latest.sender_device_id ?? `offer:${latest.transfer_id}`) === device.id ? latest : null;
  const reportTransfer = report ? ctx.transfers.find((item) => item.id === report.history_id) ?? null : null;
  const recent = reportTransfer && Date.now() - reportTransfer.updated_at_ms < DONE_WINDOW_MS ? reportTransfer : null;
  const phase = offer ? "pending" : receiving ? "receiving" : declined ? "declined" : recent ? "done" : null;
  const j = useJust(phase);
  const dir = shortDir(ctx.receiveDir || ctx.snapshot?.receive_dir || "");

  if (phase === "pending" && offer) {
    const respond = async (accept: boolean) => {
      if (await ctx.respondReceiveOffer(accept)) {
        setDeclined(accept ? null : { root: offer.root_name, count: offer.file_count });
      }
    };
    return (
      <div className={`card decide${j}`}>
        <div className="decide-h"><span className="dot dot--live" />{t("{name} 想发给你", { name: device.name })}</div>
        <div className="decide-body">
          <OfferBody offer={offer} device={device} />
          <div className="dest"><Ic name="inbox" size="xs" />{t("存到 {dir}", { dir })}</div>
          <div className="actions">
            <button type="button" className="btn" disabled={ctx.busy === "receive"} onClick={() => void respond(false)}>{t("拒绝")}</button>
            <button type="button" className="btn btn--primary" disabled={ctx.busy === "receive"} onClick={() => void respond(true)}>{t("接收")}</button>
          </div>
        </div>
      </div>
    );
  }

  if (phase === "receiving" && receiving) {
    const pct = progressPercent(receiving);
    return (
      <div className={`card decide${j}`}>
        <div className="decide-h"><span className="dot dot--live" />{t("正在接收")}</div>
        <div className="decide-body">
          <div className="decide-title">{receiving.root_name || t("文件")}</div>
          <div className="decide-meta"><span className="num">{fmt(receiving.total_bytes)}</span><span>·</span><span>{t("来自 {name}", { name: device.name })}</span></div>
          <div className="bar"><i style={{ width: `${pct}%` }} /></div>
          <div className="nums"><b>{pct}%</b><span>{fmt(receiving.bytes_transferred)} / {fmt(receiving.total_bytes)}</span></div>
        </div>
      </div>
    );
  }

  if (phase === "declined" && declined) {
    return (
      <div className={`card decide${j}`}>
        <div className="resolved">
          <Ic name="x" size="sm" />
          {declined.count > 1
            ? t("已拒绝 {name} 发来的 {n} 项", { name: device.name, n: declined.count })
            : t("已拒绝 {name} 发来的「{root}」", { name: device.name, root: declined.root })}
        </div>
      </div>
    );
  }

  if (phase === "done" && recent && report) {
    const verified = report.verified;
    return (
      <div className={`card decide${j}`}>
        <div className="decide-h" style={{ color: verified ? "var(--ok)" : undefined }}>
          <Ic name="checkCircle" size="sm" />{t(verified ? "已收到 · SHA-256 已校验" : "已收到")}
        </div>
        <div className="decide-body">
          <div className="decide-title">{report.file_count > 1 ? t("{name} 等 {n} 项", { name: report.root_name, n: report.file_count }) : report.root_name}</div>
          <div className="decide-meta"><span className="num">{fmt(recent.total_bytes)}</span><SecurityLabel transfer={recent} /></div>
          <div className="bar is-done"><i style={{ width: "100%" }} /></div>
          <div className="nums"><span>{t("存在 {dir}", { dir: shortDir(recent.receive_dir || ctx.receiveDir) })}</span></div>
          <div className="actions" style={{ gridTemplateColumns: "1fr" }}>
            <button type="button" className="btn" disabled={ctx.busy === "open"} onClick={() => void ctx.openTransferLocation(recent)}>{t("打开文件夹")}</button>
          </div>
        </div>
      </div>
    );
  }

  return null;
}

function OfferBody({ offer, device }: { offer: PendingReceiveOfferDto; device: DeviceView }) {
  const { t } = useAppContext();
  const shown = offer.files.slice(0, PREVIEW);
  const more = Math.max(0, offer.file_count - shown.length);
  const fp = offer.security_mode === "authenticated_encrypted_session" ? offer.sender_public_key_fingerprint : null;
  const mismatch = !!device.trusted && Boolean(fp) && !sameFingerprint(fp, device.fingerprint);
  const resume = offer.resume_summary;
  const repeated = shown.length === 1 && offer.file_count === 1 && shown[0].manifest_path === offer.root_name;

  return (
    <>
      <div className="decide-title">
        {offer.file_count > 1 ? t("{name} 等 {n} 项", { name: offer.root_name, n: offer.file_count }) : offer.root_name}
      </div>
      <div className="decide-meta">
        <span className="num">{fmt(offer.total_bytes)}</span>
        {!fp && <SecurityLabel transfer={offer} />}
        {fp && (
          <>
            <span>·</span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
              <Ic name="lock" size="xs" />{t("指纹")} <span className="mono">{groupFingerprint(fp)}</span>
            </span>
          </>
        )}
        {mismatch && <span className="state-bad"><Ic name="alert" size="xs" />{t("和配对时的指纹不一致")}</span>}
        {resume && resume.partial_file_count > 0 && <span>{t("可续传 {n} 个文件", { n: resume.partial_file_count })}</span>}
        {resume && resume.completed_file_count > 0 && <span>{t("跳过 {n} 个已完成文件", { n: resume.completed_file_count })}</span>}
        {resume && resume.received_bytes > 0 && <span>{t("已收到 {size}", { size: fmt(resume.received_bytes) })}</span>}
      </div>
      {shown.length > 0 && !repeated && (
        <div className="files">
          {shown.map((file) => (
            <div className="file" key={file.manifest_path}>
              <Thumb name={file.manifest_path} size="xs" />
              <span>{lastPathSegment(file.manifest_path)}</span>
              <small>{fmt(file.size)}</small>
            </div>
          ))}
          {more > 0 && <div className="file"><span /><span>{t("还有 {n} 项", { n: more })}</span><small /></div>}
        </div>
      )}
    </>
  );
}
