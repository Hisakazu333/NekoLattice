import { useEffect, useState } from "react";
import { useAppContext } from "../context/AppContext";
import { errorMessage } from "../context/helpers";
import { useAccessDecision } from "../shell/AccessNotice";
import { Fingerprint } from "../ui/Fingerprint";
import { fingerprintDisplay } from "../ui/fingerprintFormat";
import { operations, outcomes, levelLabel, type AccessEvent } from "../shell/workspaceAccess";
import { invokeCommand } from "../tauri";
import { Group, Row, Select } from "../ui/lattice";
import { Ic } from "../ui/icons";
import { matchesHistory } from "../pages/tasks/historySearch";
import { ConfirmRow } from "./parts";

/** Loaded only on this computer, only while expanded. */
export function WorkspaceAudit({ count, busy }: { count: number; busy: boolean }) {
  const { t, locale } = useAppContext();
  const [events, setEvents] = useState<AccessEvent[] | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [problem, setProblem] = useState("");
  const [limit, setLimit] = useState(25);
  const [query, setQuery] = useState("");
  const [outcome, setOutcome] = useState("all");
  const decide = useAccessDecision();
  const open = events !== null;
  const shown = events?.filter(e =>
    (outcome === "all" || e.outcome === outcome) && (!query.trim() || matchesHistory(query, [
      e.name, e.device_id, e.fingerprint, e.path, e.previous_path, t(operations[e.operation]),
      t(outcomes[e.outcome]), e.level && t(levelLabel[e.level])
    ]))
  );
  function reset() {
    setQuery("");
    setOutcome("all");
    setConfirm(false);
    setLimit(25);
  }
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
        <button className="btn" aria-expanded={open} onClick={() => { reset(); setEvents(open ? null : []); }}>
          {t(open ? "收起" : "查看记录")}
        </button>
      </div>
    </Row>
    {open && confirm && <ConfirmRow title={t(query || outcome !== "all" ? "清空全部访问记录？" : "清空访问记录？")} sub={t("不会改变任何设备权限。")} yes={t("清空")} busy={busy}
      onNo={() => setConfirm(false)} onYes={async () => {
        if (await decide({ action: "clear_audit" })) { reset(); setEvents([]); }
      }} />}
    {open && problem && <Row title={t(problem)} />}
    {!!events?.length && <div className="row grant-filter">
      <label className="history-search">
        <Ic name="search" size="sm" />
        <input type="search" aria-label={t("搜索设备、文件或指纹")} placeholder={t("搜索设备、文件或指纹")}
          value={query} onChange={event => { setQuery(event.target.value); setConfirm(false); setLimit(25); }} />
      </label>
      <Select label={t("筛选访问结果")} value={outcome}
        options={[["all", t("全部结果")], ...Object.entries(outcomes).map(([key, text]) => [key, t(text)] as const)]}
        onChange={value => { setOutcome(value); setConfirm(false); setLimit(25); }} />
    </div>}
    {!!events?.length && !shown?.length && <Row title={t("没有匹配的记录")} />}
    {shown?.slice(0, limit).map((e, index) => (
      <div className="row stack grant-event" key={[e.at_ms, index].join(":")}>
        <div className="grant-who">
          <strong><bdi>{e.name}</bdi> · {t(operations[e.operation])}{e.level && <> · {t(levelLabel[e.level])}</>}</strong>
          <span className={["denied", "conflict", "failed"].includes(e.outcome) ? "is-danger" : ""}>{t(outcomes[e.outcome])}</span>
        </div>
        {(e.path || e.previous_path) && <span className="mono grant-path">
          {e.previous_path && <><bdi>{e.previous_path}</bdi> → </>}<bdi>{e.path}</bdi>
        </span>}
        <details><summary>{new Date(e.at_ms).toLocaleString(locale)} · <bdi className="mono">{fingerprintDisplay(e.fingerprint).summary}</bdi></summary>
          <Fingerprint value={e.fingerprint} compact />
        </details>
      </div>
    ))}
    {shown && shown.length > limit && <Row title=""><button className="btn" onClick={() => setLimit(limit + 25)}>{t("显示更多")}</button></Row>}
  </Group>;
}
