import { useEffect, useRef, useState } from "react";
import { useAppContext } from "../../context/AppContext";
import { errorMessage } from "../../context/helpers";
import type { DeviceView } from "../../shell/model";
import { useNav } from "../../shell/nav";
import { refreshDeviceShare } from "../../shell/remoteShares";
import type { ShareState } from "../../shell/shareProbe";
import { Fingerprint } from "../../ui/Fingerprint";
import { LEVELS, levelLabel, type AccessLevel, type RequestReceipt } from "../../shell/workspaceAccess";
import { invokeCommand } from "../../tauri";
import { Seg } from "../../ui/lattice";

interface Props {
  device: DeviceView;
  share: Extract<ShareState, { phase: "locked" }>;
}

export function RequestAccess({ device, share }: Props) {
  const { t } = useAppContext();
  const nav = useNav();
  const dialog = useRef<HTMLDialogElement>(null);
  const [level, setLevel] = useState<AccessLevel>("read");
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, tick] = useState(Date.now);
  const receipt = share.pending;
  const retry = Math.max(0, Math.ceil((share.retryAt - now) / 1000));
  useEffect(() => {
    if (!share.retryAt) return;
    const timer = window.setInterval(() => {
      tick(Date.now());
      if (Date.now() >= share.retryAt) window.clearInterval(timer);
    }, 500);
    return () => window.clearInterval(timer);
  }, [share.retryAt]);

  const send = async () => {
    if (!device.trusted || busy) return;
    setBusy(true);
    setProblem("");
    try {
      if (receipt) {
        await invokeCommand("remote_access_cancel_request", { deviceId: device.id, requestId: receipt.request_id });
      } else {
        await invokeCommand<RequestReceipt>("remote_access_request", {
          deviceId: device.id, fingerprint: device.fingerprint, level, reason: reason.trim()
        });
        dialog.current?.close();
      }
    } catch (err) {
      const message = t(errorMessage(err));
      if (dialog.current?.open) setProblem(message);
      else nav.toast(message, { tone: "error", icon: "alert" });
    } finally {
      await refreshDeviceShare(device.id);
      setBusy(false);
    }
  };

  if (receipt) return <button className="btn" disabled={busy} onClick={() => void send()}>{t("取消申请")}</button>;
  return <>
    <button className="btn" disabled={!device.trusted || busy || !!retry} onClick={() => {
      dialog.current?.showModal();
    }}>{retry ? t("{n} 秒", { n: retry }) : t("申请访问")}</button>
    <dialog className="grant-dialog" ref={dialog} aria-label={t("申请访问")}
      onClose={() => { setReason(""); setLevel("read"); setProblem(""); }}
      onCancel={e => { if (busy) e.preventDefault(); }}>
      <form onSubmit={event => { event.preventDefault(); void send(); }}>
        <h2>{t("向 {name} 申请访问", { name: device.name })}</h2>
        <Fingerprint value={device.fingerprint} compact />
        <Seg label={t("权限")} value={level} items={LEVELS.map(v => [v, t(levelLabel[v])] as const)} onChange={setLevel} disabled={busy} />
        <input maxLength={120} disabled={busy} value={reason} onChange={e => setReason(e.target.value)}
          placeholder={t("说明用途（可选）")} aria-label={t("说明用途（可选）")} />
        {problem && <p role="alert">{problem}</p>}
        <div className="confirm-actions">
          <button type="button" className="btn" disabled={busy} onClick={() => dialog.current?.close()}>{t("取消")}</button>
          <button type="submit" className="btn btn--primary" disabled={busy}>{t("申请访问")}</button>
        </div>
      </form>
    </dialog>
  </>;
}
