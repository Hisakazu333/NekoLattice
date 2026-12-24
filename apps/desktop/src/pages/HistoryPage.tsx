/* 记录：文件往来来自传输记录，AI 与应用来自本机接入的动作结果，按时间混排、按天分组。
   两类都有时才给筛选；右上角能直接打开收件文件夹。没有任何记录时按现在的情况给下一步。 */
import { Fragment, useState, type ReactNode } from "react";
import { useAppContext } from "../context/AppContext";
import type { AppContextType } from "../context/appContextTypes";
import { dayLabel, fmt, startOfToday, trustedName, when } from "../shell/model";
import { useNav } from "../shell/nav";
import type { LocalBridgePendingActionResultDto, TransferDto } from "../types";
import { Ic, Thumb } from "../ui/icons";
import { Empty, Seg, Tier } from "../ui/lattice";
import { TransferState, useTransferMenu } from "./tasks/transferMenu";

export type LogFilter = "all" | "file" | "ai";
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
  const { rowProps, moreButton, menu } = useTransferMenu();

  const hasApps = ctx.localBridgeActionResults.length > 0;
  const shown = hasApps ? filter : "file";
  const files = shown === "ai" ? [] : ctx.transfers.map((item) => ({ at: item.created_at_ms, file: item }));
  const apps = shown === "file" ? [] : ctx.localBridgeActionResults.map((item) => ({ at: item.claimed_at_ms || item.requested_at_ms, app: item }));
  const rows = [...files, ...apps].sort((a, b) => b.at - a.at).slice(0, SHOWN);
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
        {hasApps && (
          <Seg
            label={t("记录类型")}
            items={[["all", t("全部")], ["file", t("文件往来")], ["ai", t("AI 与应用")]] as const}
            value={filter}
            onChange={setFilter}
          />
        )}
        <span className="count">{t("{n} 条", { n: shown === "ai" ? apps.length : shown === "file" ? files.length : files.length + apps.length })}</span>
        <button type="button" className="btn btn--plain log-open" disabled={!dir} onClick={() => void ctx.openPath(dir)}>
          <Ic name="folderOpen" size="sm" />{t("打开收件文件夹")}
        </button>
      </div>
      {rows.length === 0 && (
        <div className="card"><div className="resolved" style={{ padding: "6px 0 4px" }}><Ic name="clock" size="sm" />{t("这一类还没有记录")}</div></div>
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
      <Thumb name={name} size="sm" />
      <div style={{ minWidth: 0 }}>
        <span className="t">{name}</span>
        <span className="m">
          <span className="dir"><Ic name={out ? "up" : "down"} /></span>
          {t(out ? "发给 {name}" : "来自 {name}", { name: peer })} · {meta}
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
  const subject = result.bundle_type ? `${what} · ${result.bundle_type}` : what;
  const at = result.claimed_at_ms || result.requested_at_ms;
  return (
    <div className="list-row">
      <span className="icon-tile icon-tile--sm"><Ic name="bot" /></span>
      <div style={{ minWidth: 0 }}>
        <span className="t">{subject}</span>
        <span className="m">{result.client_display_name} · <Tier k="write" /></span>
      </div>
      <div className="end"><span>{when(at, t)}</span><ResultState result={result} /></div>
    </div>
  );
}

function ResultState({ result }: { result: LocalBridgePendingActionResultDto }) {
  const { t } = useAppContext();
  const status = result.lifecycle_status || result.status;
  if (status === "succeeded" || status === "ok") return <span className="state-ok"><Ic name="check" size="xs" />{t("完成")}</span>;
  if (status === "queued" || status === "running") return <span className="ok-text" style={{ color: "var(--accent-text)" }}>{t("进行中")}</span>;
  const why = status === "cancelled" ? t("已取消")
    : status === "declined" || result.reason === "declined" ? t("你拒绝了")
      : status === "conflict" ? t("有冲突") : t("失败");
  return <span className="state-bad" title={t(result.message)}><Ic name="x" size="xs" />{why}</span>;
}
