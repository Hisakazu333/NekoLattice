/* 原型 offerCard()：这台设备发来的东西。等你决定时列出文件和对方指纹，接收 / 拒绝走 respondReceiveOffer；
   接收中显示进度；刚收完显示校验结果和「打开文件夹」；拒绝后留一行结果。 */
import { useState } from "react";
import { useAppContext } from "../../context/AppContext";
import { lastPathSegment } from "../../context/helpers";
import { Fingerprint } from "../../ui/Fingerprint";
import { fmt, type DeviceView } from "../../shell/model";
import { progressPercent } from "../../transferProgress";
import type { PendingReceiveOfferDto, TransferStatusDto } from "../../types";
import { Ic, Thumb } from "../../ui/icons";
import { useJust } from "../../ui/lattice";
import { DecisionRow } from "../tasks/DecisionRow";
import { ReceivedActions } from "../tasks/ReceivedActions";
import { SecurityLabel } from "../tasks/transferMenu";
import { DONE_WINDOW_MS, sameFingerprint, shortDir } from "./deviceData";

const PREVIEW = 4;

export function IncomingCard({ device, receiving, inList = false }: {
  device: DeviceView;
  receiving: TransferStatusDto | null;
  inList?: boolean;
}) {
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
    const fp = offer.security_mode === "authenticated_encrypted_session" ? offer.sender_public_key_fingerprint : null;
    const mismatch = Boolean(device.trusted && fp && !sameFingerprint(fp, device.fingerprint));
    const title = offer.file_count > 1 ? t("{name} 等 {n} 项", { name: offer.root_name, n: offer.file_count }) : offer.root_name;
    const reject = <button type="button" className="btn" disabled={ctx.busy === "receive"}
      onClick={() => void respond(false)}>{t("拒绝")}</button>;
    const accept = <button type="button" className="btn btn--primary" disabled={ctx.busy === "receive"}
      onClick={() => void respond(true)}>{t("接收")}</button>;
    const content = (
      <div className="decide-info">
        {!inList && <div className="decide-title">{title}</div>}
        <div className="decide-meta">
          {!inList && <span className="num">{fmt(offer.total_bytes)}</span>}
          {fp ? <Fingerprint value={fp} compact /> : <SecurityLabel transfer={offer} />}
          {!inList && mismatch && <span className="state-bad"><Ic name="alert" size="xs" />{t("和配对时的指纹不一致")}</span>}
          <ResumeInfo offer={offer} />
        </div>
        <OfferFiles offer={offer} />
        <div className="dest"><Ic name="inbox" size="xs" />{t("存到 {dir}", { dir })}</div>
      </div>
    );

    if (inList) {
      const review = mismatch || !device.trusted || !fp;
      return (
        <DecisionRow icon="down" title={title} review={review}
          meta={<>
            <span>{t("来自 {name}", { name: device.name })} · {fmt(offer.total_bytes)}</span>
            {mismatch ? <span className="state-bad"><Ic name="alert" size="xs" />{t("和配对时的指纹不一致")}</span>
              : review ? <SecurityLabel transfer={offer} /> : <span title={t("已认证加密")}><Ic name="lock" size="xs" /></span>}
          </>}
          actions={<>{reject}{!review && accept}</>}
        >
          {content}
          {review && <div className="actions">{reject}{accept}</div>}
        </DecisionRow>
      );
    }

    return (
      <div className={`card decide${j}`}>
        <div className="decide-h"><span className="dot dot--live" />{t("{name} 想发给你", { name: device.name })}</div>
        <div className="decide-body">
          {content}
          <div className="actions">{reject}{accept}</div>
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
          <ReceivedActions item={recent} />
        </div>
      </div>
    );
  }

  return null;
}

function ResumeInfo({ offer }: { offer: PendingReceiveOfferDto }) {
  const { t } = useAppContext();
  const resume = offer.resume_summary;
  if (!resume) return null;
  return (
    <>
      {resume.partial_file_count > 0 && <span>{t("可续传 {n} 个文件", { n: resume.partial_file_count })}</span>}
      {resume.completed_file_count > 0 && <span>{t("跳过 {n} 个已完成文件", { n: resume.completed_file_count })}</span>}
      {resume.received_bytes > 0 && <span>{t("已收到 {size}", { size: fmt(resume.received_bytes) })}</span>}
    </>
  );
}

function OfferFiles({ offer }: { offer: PendingReceiveOfferDto }) {
  const { t } = useAppContext();
  const shown = offer.files.slice(0, PREVIEW);
  const more = Math.max(0, offer.file_count - shown.length);
  const repeated = shown.length === 1 && offer.file_count === 1 && shown[0].manifest_path === offer.root_name;
  if (!shown.length || repeated) return null;
  return (
    <div className="files">
      {shown.map((file) => (
        <div className="file" key={file.manifest_path}>
          <Thumb name={file.manifest_path} size="xs" />
          <span title={file.manifest_path}>{lastPathSegment(file.manifest_path)}</span>
          <small>{fmt(file.size)}</small>
        </div>
      ))}
      {more > 0 && <div className="file"><span /><span>{t("还有 {n} 项", { n: more })}</span><small /></div>}
    </div>
  );
}
