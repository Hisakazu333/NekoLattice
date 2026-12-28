import { useEffect, useRef } from "react";
import { useAppContext } from "../context/AppContext";
import { errorMessage } from "../context/helpers";
import { Ic } from "../ui/icons";
import { useNav } from "./nav";
import { refreshHostShare, runHostShare, useHostShare } from "./hostShare";

export function useAccessDecision() {
  const { t } = useAppContext();
  const nav = useNav();
  return async (decision: Record<string, unknown>) => {
    try {
      return await runHostShare("remote_access_manage", { decision, title: t("选择授权的子文件夹") });
    } catch (err) {
      nav.toast(t(errorMessage(err)), { tone: "error", icon: "alert" });
      void refreshHostShare();
      return null;
    }
  };
}

/** Always present, including above preferences. Only the host can approve. */
export function AccessNotice() {
  const { host, busy, failed } = useHostShare();
  const { t } = useAppContext();
  const nav = useNav();
  const decide = useAccessDecision();
  const lastChange = useRef<number | null>(null);
  const activeBeforeError = useRef(false);
  useEffect(() => {
    if (host) activeBeforeError.current = host.enabled;
    if (!host?.enabled && !failed) return;
    const timer = window.setInterval(refreshHostShare, 1200);
    return () => window.clearInterval(timer);
  }, [host?.enabled, failed]);

  useEffect(() => {
    if (!host) return;
    const change = host.last_change;
    if (change?.path && lastChange.current !== null && change.at_ms > lastChange.current) {
      nav.toast(t("{name} 更改了 {path}", { name: change.name, path: change.path }), { icon: "folderOpen" });
    }
    lastChange.current = change?.at_ms ?? 0;
  }, [host, t, nav]);

  if (failed && activeBeforeError.current) {
    return <div className="access-banner" role="alert"><Ic name="alert" /><strong>{t("无法读取共享状态")}</strong>
      <button className="btn" onClick={() => void refreshHostShare()}>{t("重试")}</button></div>;
  }
  if (!host?.enabled) return null;
  const session = host.sessions[0];
  const pending = host.pending[0];
  const active = host.grants.filter(g => g.active);
  if (!session && !pending && !active.length) return null;
  const show = () => {
    nav.openPrefs("workspace");
    window.requestAnimationFrame(() => {
      const row = document.querySelector<HTMLElement>(".prefs-body .grant-edit, .prefs-body .grant-row");
      if (!row) return;
      row.scrollIntoView({ block: "nearest" });
      row.tabIndex = -1;
      row.focus({ preventScroll: true });
    });
  };
  return (
    <div className="access-banner" role="status" aria-live="polite">
      <Ic name={session ? "terminal" : "folderOpen"} />
      {session ? <>
        <strong>{session.ready ? t("{name} 正在使用隔离终端", { name: session.name }) :
          <><bdi>{session.name}</bdi> · {t("正在连接隔离终端…")}</>}</strong>
        <button className="btn btn--danger" disabled={busy} onClick={() => void decide({ action: "disconnect", session_id: session.session_id })}>{t("断开")}</button>
      </> : pending ? (
        <strong>{t(pending.grant_id ? "{name} 申请隔离终端" : "{name} 申请访问文件夹", { name: pending.name })}</strong>
      ) : (
        <strong>{t("最近访问")} · {active.map(g => g.name).join(" · ")}</strong>
      )}
      {!session && !pending && active.length === 1 && <button className="btn btn--danger" disabled={busy}
        onClick={() => void decide({ action: "revoke", grant_id: active[0].id })}>{t("撤销授权")}</button>}
      <button className="btn" onClick={show}>{t(pending ? "查看申请" : "管理")}</button>
    </div>
  );
}
