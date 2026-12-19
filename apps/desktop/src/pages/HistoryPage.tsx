/* 原型 historyPage()：「记录」。文件往来来自传输记录，AI 与应用来自本机接入的动作结果，
   按时间混排，可以只看其中一类。没有任何记录时给配对入口。 */
import { useState, type ReactNode } from "react";
import { useAppContext } from "../context/AppContext";
import type { AppContextType } from "../context/appContextTypes";
import { fmt, trustedName, when } from "../shell/model";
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

  const files = filter === "ai" ? [] : ctx.transfers.map((item) => ({ at: item.created_at_ms, file: item }));
  const apps = filter === "file" ? [] : ctx.localBridgeActionResults.map((item) => ({ at: item.claimed_at_ms || item.requested_at_ms, app: item }));
  const rows = [...files, ...apps].sort((a, b) => b.at - a.at);

  if (ctx.transfers.length === 0 && ctx.localBridgeActionResults.length === 0) {
    return (
      <div className="page">
        <Empty
          icon="clock"
          title={t("还没有记录")}
          action={ctx.trustedDevices.length === 0
            ? <button type="button" className="btn btn--primary" onClick={() => nav.go("pair")}>{t("配对第一台设备")}</button>
            : undefined}
        />
      </div>
    );
  }

  return (
    <div className="page">
      <div className="log-bar">
        <Seg
          label={t("记录类型")}
          items={[["all", t("全部")], ["file", t("文件往来")], ["ai", t("AI 与应用")]] as const}
          value={filter}
          onChange={setFilter}
        />
        <span className="count">{t("{n} 条", { n: rows.length })}</span>
      </div>
      <div className="card">
        {rows.length === 0 && (
          <div className="resolved" style={{ padding: "6px 0 4px" }}><Ic name="clock" size="sm" />{t("这一类还没有记录")}</div>
        )}
        {rows.slice(0, SHOWN).map((row) => ("file" in row && row.file ? (
          <FileRow key={`f-${row.file.id}`} transfer={row.file} peer={peerLabel(ctx, row.file)} rowProps={rowProps(row.file)} more={moreButton(row.file)} />
        ) : "app" in row && row.app ? (
          <AppRow key={`a-${row.app.request_id}`} result={row.app} />
        ) : null))}
      </div>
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
        <div className="end"><span>{when(transfer.created_at_ms)}</span><TransferState transfer={transfer} /></div>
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
      <div className="end"><span>{when(at)}</span><ResultState result={result} /></div>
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
  return <span className="state-bad" title={result.message}><Ic name="x" size="xs" />{why}</span>;
}
