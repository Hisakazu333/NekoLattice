import { useEffect, useState } from "react";
import { useAppContext } from "../context/AppContext";
import { errorMessage } from "../context/helpers";
import { useAccessDecision } from "../shell/AccessNotice";
import { operations, outcomes, levelLabel, type AccessEvent } from "../shell/workspaceAccess";
import { invokeCommand } from "../tauri";
import { Group, Row } from "../ui/lattice";
import { ConfirmRow } from "./parts";

/** Loaded only on this computer, only while expanded. */
export function WorkspaceAudit({ count, busy }: { count: number; busy: boolean }) {
  const { t, locale } = useAppContext();
  const [events, setEvents] = useState<AccessEvent[] | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [problem, setProblem] = useState("");
  const [limit, setLimit] = useState(25);
  const decide = useAccessDecision();
  const open = events !== null;
  useEffect(() => {
    if (!open) return;
    let done = false;
    const load = () => {
      void invokeCommand<AccessEvent[]>("remote_access_audit").then(next => {
        if (done) return;
        setProblem("");
        setEvents(next);
      }).catch(error => { if (!done) setProblem(errorMessage(error)); });
    };
    load();
    const timer = window.setInterval(load, 4000);
    return () => { done = true; window.clearInterval(timer); };
  }, [open, count]);

  return <Group title={t("访问记录")} foot={t("仅本机保留最近 500 条，不记录文件内容或终端输入输出。")}>
    <Row title={t("{n} 条记录", { n: count })}>
      <div className="confirm-actions">
        {open && count > 0 && <button className="btn btn--plain is-danger" disabled={busy} onClick={() => setConfirm(true)}>{t("清空")}</button>}
        <button className="btn" aria-expanded={open} onClick={() => { setConfirm(false); setEvents(open ? null : []); setLimit(25); }}>
          {t(open ? "收起" : "查看记录")}
        </button>
      </div>
    </Row>
    {open && confirm && <ConfirmRow title={t("清空访问记录？")} sub={t("不会改变任何设备权限。")} yes={t("清空")} busy={busy}
      onNo={() => setConfirm(false)} onYes={async () => {
        if (await decide({ action: "clear_audit" })) { setConfirm(false); setEvents([]); }
      }} />}
    {open && problem && <Row title={t(problem)} />}
    {events?.slice(0, limit).map((e, index) => (
      <div className="row stack grant-event" key={[e.at_ms, index].join(":")}>
        <div className="grant-who">
          <strong><bdi>{e.name}</bdi> · {t(operations[e.operation])}{e.level && <> · {t(levelLabel[e.level])}</>}</strong>
          <span className={["denied", "conflict", "failed"].includes(e.outcome) ? "is-danger" : ""}>{t(outcomes[e.outcome])}</span>
        </div>
        {e.path && <bdi className="mono grant-path">{e.path}</bdi>}
        <details><summary>{new Date(e.at_ms).toLocaleString(locale)} · {e.fingerprint.slice(0, 12)}…</summary>
          <span className="mono grant-pin">{e.fingerprint}</span>
        </details>
      </div>
    ))}
    {events && events.length > limit && <Row title=""><button className="btn" onClick={() => setLimit(limit + 25)}>{t("显示更多")}</button></Row>}
  </Group>;
}
