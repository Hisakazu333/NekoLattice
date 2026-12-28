/* 记录：文件往来来自传输记录，AI 与应用来自本机接入的动作结果，按时间混排、按天分组。
   按方向筛选文件记录，统计范围跟随搜索；右上角能直接打开收件文件夹。没有任何记录时按现在的情况给下一步。 */
import { Fragment, useState, type ReactNode } from "react";
import { useAppContext } from "../context/AppContext";
import type { AppContextType } from "../context/appContextTypes";
import { dayLabel, fmt, startOfToday, trustedName, when } from "../shell/model";
import { useNav } from "../shell/nav";
import type { LocalBridgePendingActionResultDto, TransferDto } from "../types";
import { Ic, Thumb } from "../ui/icons";
import { Empty, Seg, Tier } from "../ui/lattice";
import { bundleRollbackBlockingLabel, bundleTypeLabel } from "../bundleState";
import { ClearHistory } from "./tasks/ClearHistory";
import { transferTotals } from "./tasks/transferStats";
import { matchesHistory, matchesTransfer } from "./tasks/historySearch";
import { SecurityLabel, TransferState, useTransferMenu } from "./tasks/transferMenu";

export type LogFilter = "all" | "file" | "ai" | "send" | "receive";
const SHOWN = 200;

/** 记录里的对方：可信设备用备注名，其余用对方自报的名字或地址 */
function peerLabel(ctx: AppContextType, transfer: TransferDto): string {
  const trusted = ctx.trustedDevices.find((item) => item.device_id === transfer.peer_device_id);
  if (trusted) return trustedName(trusted);
  return transfer.peer_name || transfer.target_host || ctx.t("收件码");
}

const ACTION: Record<string, string> = {
  "bundle.send": "发送资料包",
  "bundle.import": "导入资料包",
  "bundle.rollback": "撤回导入"
};

export function HistoryPage({ initial = "all" }: { initial?: LogFilter }) {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const [filter, setFilter] = useState<LogFilter>(initial);
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(SHOWN);
  const { rowProps, moreButton, menu } = useTransferMenu();

  const hasApps = ctx.localBridgeActionResults.length > 0;
  const shown = !hasApps && (filter === "file" || filter === "ai") ? "all" : filter;
  const options: [LogFilter, string][] = [["all", t("全部")], ["send", t("发出")], ["receive", t("收到")]];
  if (hasApps) options.push(["file", t("文件往来")], ["ai", t("AI 与应用")]);
  const matches = shown === "ai" ? [] : ctx.transfers.filter(item =>
    (shown === "all" || shown === "file" || item.direction === shown)
    && matchesTransfer(query, item, peerLabel(ctx, item), t));
  const totals = transferTotals(matches);
  const files = matches.map(item => ({ at: item.created_at_ms, file: item }));
  const apps = shown !== "all" && shown !== "ai" ? [] : ctx.localBridgeActionResults
    .filter(item => !query.trim() || matchesHistory(query, [
      item.client_display_name, item.bundle_type, item.bundle_type && bundleTypeLabel(item.bundle_type, t),
      item.action_kind, t(ACTION[item.action_kind] ?? item.action_kind),
      item.lifecycle_status || item.status, t(resultLabel(item)), item.rollback_blocking_reason && t(bundleRollbackBlockingLabel(item.rollback_blocking_reason)), item.message, item.message && t(item.message)
    ]))
    .map(item => ({ at: item.claimed_at_ms || item.requested_at_ms, app: item }));
  const rows = [...files, ...apps].sort((a, b) => b.at - a.at).slice(0, limit);
  const total = files.length + apps.length;
  const dir = ctx.receiveDir || ctx.snapshot?.receive_dir || "";

  if (ctx.transfers.length === 0 && !hasApps) {
    const paired = ctx.trustedDevices.length > 0;
    return (
      <div className="page">
        <Empty
          icon="clock"
          title={t("还没有收发记录")}
          sub={paired ? t("发出或收到的文件都会记在这里。") : t("先配对一台设备，之后的收发都会记在这里。")}
          action={paired
            ? <button type="button" className="btn btn--primary" onClick={() => nav.setPaletteOpen(true, t("发送文件给"))}>{t("发送文件…")}</button>
            : <button type="button" className="btn btn--primary" onClick={() => nav.go("pair")}>{t("配对新设备")}</button>}
        />
      </div>
    );
  }

  // 按天分组：同一天的放在一张卡片里，卡片上写今天 / 昨天 / 日期
  const days: Array<{ key: number; label: string; rows: typeof rows }> = [];
  for (const row of rows) {
    const key = startOfToday(row.at);
    const last = days[days.length - 1];
    if (last && last.key === key) last.rows.push(row);
    else days.push({ key, label: dayLabel(row.at, t), rows: [row] });
  }

  return (
    <div className="page">
      <div className="log-bar">
        <Seg label={t("记录类型")} items={options} value={shown}
          onChange={(next) => { setFilter(next); setLimit(SHOWN); }} />
        <label className="history-search">
          <Ic name="search" size="sm" />
          <input type="search" value={query} aria-label={t("搜索记录")} placeholder={t("搜索记录")}
            onChange={event => { setQuery(event.target.value); setLimit(SHOWN); }}
            onKeyDown={event => {
              if (event.key === "Escape" && query && !event.nativeEvent.isComposing) {
                event.stopPropagation();
                event.preventDefault();
                setQuery("");
                setLimit(SHOWN);
              }
            }} />
        </label>
        <div className="log-open">
          <button type="button" className="btn btn--plain btn--icon" disabled={!dir}
            title={t("打开收件文件夹")} aria-label={t("打开收件文件夹")} onClick={() => void ctx.openPath(dir)}>
            <Ic name="folderOpen" />
          </button>
          {!query.trim() && (shown === "all" || shown === "file") && ctx.transfers.length > 0 && <ClearHistory compact />}
        </div>
      </div>
      <div role="status" className="log-stats">
        <span>{t("{n} 条", { n: total })}</span>
        {matches.length > 0 && <>
          <span>{t("成功")} <b>{totals.succeeded}</b></span>
          <span>{t("失败")} <b>{totals.failed}</b></span>
          <span>{t("累计送达")} <b>{fmt(totals.bytes)}</b></span>
        </>}
      </div>
      {rows.length === 0 && (
        <div className="card"><div className="resolved" style={{ padding: "6px 0 4px" }}><Ic name="clock" size="sm" />{t(query.trim() ? "没有匹配的记录" : "这一类还没有记录")}</div></div>
      )}
      {days.map((day) => (
        <Fragment key={day.key}>
          <h2 className="log-day">{day.label}</h2>
          <div className="card">
            {day.rows.map((row) => ("file" in row && row.file ? (
              <FileRow key={`f-${row.file.id}`} transfer={row.file} peer={peerLabel(ctx, row.file)} rowProps={rowProps(row.file)} more={moreButton(row.file)} />
            ) : "app" in row && row.app ? (
              <AppRow key={`a-${row.app.request_id}`} result={row.app} />
            ) : null))}
          </div>
        </Fragment>
      ))}
      {total > rows.length && <button type="button" className="btn log-more" onClick={() => setLimit(n => n + SHOWN)}>{t("显示更多")}</button>}
      {menu}
    </div>
  );
}

function FileRow({ transfer, peer, rowProps, more }: {
  transfer: TransferDto; peer: string; rowProps: ReturnType<ReturnType<typeof useTransferMenu>["rowProps"]>; more: ReactNode;
}) {
  const { t } = useAppContext();
  const out = transfer.direction === "send";
  const name = transfer.root_name || t("未命名传输");
  const meta = transfer.file_count > 1
    ? `${fmt(transfer.total_bytes)} · ${t("{n} 项", { n: transfer.file_count })}`
    : fmt(transfer.total_bytes);
  return (
    <div className="list-row" {...rowProps}>
      <Thumb name={name} size="sm" group={transfer.file_count > 1} />
      <div style={{ minWidth: 0 }}>
        <span className="t">{name}</span>
        <span className="m">
          <span className="dir"><Ic name={out ? "up" : "down"} /></span>
          <span className="log-meta">{transfer.id.startsWith("workspace-") && <>{t("工作区")} · </>}{t(out ? "发给 {name}" : "来自 {name}", { name: peer })} · {meta}</span>
          <SecurityLabel transfer={transfer} />
        </span>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
        <div className="end"><span>{when(transfer.created_at_ms, t)}</span><TransferState transfer={transfer} /></div>
        {more}
      </div>
    </div>
  );
}

function AppRow({ result }: { result: LocalBridgePendingActionResultDto }) {
  const { t } = useAppContext();
  const what = t(ACTION[result.action_kind] ?? result.action_kind);
  const subject = result.bundle_type ? `${what} · ${bundleTypeLabel(result.bundle_type, t)}` : what;
  const at = result.claimed_at_ms || result.requested_at_ms;
  const reason = result.rollback_blocking_reason && t(bundleRollbackBlockingLabel(result.rollback_blocking_reason));
  return (
    <div className="list-row">
      <span className="icon-tile icon-tile--sm"><Ic name="bot" /></span>
      <div style={{ minWidth: 0 }}>
        <span className="t">{subject}</span>
        <span className="m">{result.client_display_name} · <Tier k="write" />{reason && <> · {reason}</>}</span>
      </div>
      <div className="end"><span>{when(at, t)}</span><ResultState result={result} /></div>
    </div>
  );
}

function resultLabel(result: LocalBridgePendingActionResultDto) {
  const status = result.lifecycle_status || result.status;
  if (status === "succeeded" || status === "ok") return "完成";
  if (status === "queued" || status === "running") return "进行中";
  if (status === "cancelled") return "已取消";
  if (status === "declined" || result.reason === "declined") return "你拒绝了";
  return status === "conflict" ? "有冲突" : "失败";
}

function ResultState({ result }: { result: LocalBridgePendingActionResultDto }) {
  const { t } = useAppContext();
  const label = resultLabel(result);
  if (label === "完成") return <span className="state-ok"><Ic name="check" size="xs" />{t(label)}</span>;
  if (label === "进行中") return <span className="ok-text" style={{ color: "var(--accent-text)" }}>{t(label)}</span>;
  return <span className="state-bad" title={result.rollback_blocking_reason ? t(bundleRollbackBlockingLabel(result.rollback_blocking_reason)) : t(result.message)}><Ic name="x" size="xs" />{t(label)}</span>;
}
