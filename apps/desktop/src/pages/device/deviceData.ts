/* 设备页要的派生数据：和这台设备的往来、本周统计、正在发给它 / 正在从它那里收的那一项。
   这里只整理 AppContext 里的真实状态，不发命令。 */
import type { AppContextType } from "../../context/appContextTypes";
import type { TransferDto, TransferStatusDto } from "../../types";
import { isActiveTransfer } from "../../shell/model";

/** 刚完成的传输在卡片上多留一会儿（原型的「刚刚送达」「已收到」） */
export const DONE_WINDOW_MS = 2 * 60 * 1000;

export function isOk(status: string): boolean {
  return status === "succeeded" || status === "done" || status === "completed";
}

/** 状态标签的文字：标签本身和 ⌘K 按状态搜记录用同一份 */
export function transferStateText(transfer: TransferDto): string {
  if (isOk(transfer.status)) return "已校验";
  if (transfer.status === "failed") return "失败";
  if (transfer.status === "cancelled") return "已取消";
  if (transfer.status === "declined") return "对方拒绝";
  return "进行中";
}

/** 和这台设备的往来，新的在前 */
export function peerTransfers(transfers: TransferDto[], id: string): TransferDto[] {
  return transfers
    .filter((item) => item.peer_device_id === id)
    .sort((a, b) => b.created_at_ms - a.created_at_ms);
}

/** 本周从周一零点算起 */
export function startOfWeek(now = Date.now()): number {
  const day = new Date(now);
  day.setHours(0, 0, 0, 0);
  day.setDate(day.getDate() - ((day.getDay() + 6) % 7));
  return day.getTime();
}

export interface WeekStats {
  count: number;
  bytes: number;
  lastMs: number;
}

export function weekStats(history: TransferDto[], now = Date.now()): WeekStats {
  const from = startOfWeek(now);
  const week = history.filter((item) => item.created_at_ms >= from);
  return {
    count: week.length,
    bytes: week.reduce((sum, item) => sum + item.transferred_bytes, 0),
    lastMs: history[0]?.updated_at_ms ?? 0
  };
}

/** 正在发的那一项发给谁：队列里正在执行的条目说了算；直接发送时看当前选中的设备（和侧栏进度环同一口径） */
export function sendingTarget(ctx: Pick<AppContextType, "sendQueue" | "selectedDeviceId">): string | null {
  const running = ctx.sendQueue.find((entry) => entry.inFlight);
  if (running) return running.kind === "device" ? running.target : null;
  return ctx.selectedDeviceId;
}

/** 发给这台设备的那一项：正在进行，或者刚刚送达 */
export function sendTo(
  ctx: Pick<AppContextType, "sendQueue" | "selectedDeviceId" | "sendTransferStatus">,
  id: string,
  now = Date.now()
): TransferStatusDto | null {
  const status = ctx.sendTransferStatus;
  if (!status || sendingTarget(ctx) !== id) return null;
  if (status.phase === "completed") return now - status.updated_at_ms < DONE_WINDOW_MS ? status : null;
  return isActiveTransfer(status) ? status : null;
}

/** 正在收的那一项是不是这台设备发来的：在这一页上见过它的来件，或者记录里有它的未完成接收 */
export function receivingFrom(
  ctx: Pick<AppContextType, "receiveTransferStatus" | "transfers">,
  id: string,
  offeredRoots: ReadonlySet<string>
): TransferStatusDto | null {
  const status = ctx.receiveTransferStatus;
  if (!isActiveTransfer(status)) return null;
  const root = status.root_name ?? "";
  if (offeredRoots.has(root)) return status;
  const inRecord = ctx.transfers.some((item) => item.direction === "receive"
    && item.peer_device_id === id
    && item.root_name === root
    && !isOk(item.status) && item.status !== "failed" && item.status !== "cancelled");
  return inRecord ? status : null;
}

/** 收到的文字片段：单个 .txt 接收成功 */
export function isTextSnippet(item: TransferDto): boolean {
  return item.direction === "receive"
    && isOk(item.status)
    && item.file_count === 1
    && (item.root_name ?? "").toLowerCase().endsWith(".txt");
}

/** 路径只留最后两级，例如 下载/NekoLattice */
export function shortDir(path: string): string {
  const parts = (path || "").replace(/\\/g, "/").split("/").filter(Boolean);
  return parts.slice(-2).join("/") || path;
}

/** 完整路径，但把用户主目录写成 ~，例如 ~/Downloads/NekoLattice */
export function tildePath(path: string): string {
  const unix = (path || "").replace(/\\/g, "/");
  return unix.replace(/^(\/Users\/[^/]+|\/home\/[^/]+|[A-Za-z]:\/Users\/[^/]+)(?=\/|$)/, "~");
}

export function sameFingerprint(a: string | null | undefined, b: string | null | undefined): boolean {
  const clean = (value: string | null | undefined) => (value || "").replace(/[^0-9a-z]/gi, "").toUpperCase();
  return clean(a) === clean(b);
}

export function etaText(t: AppContextType["t"], seconds: number): string {
  if (seconds < 60) return t("剩约 {n} 秒", { n: Math.max(1, Math.round(seconds)) });
  if (seconds < 3600) return t("剩约 {n} 分钟", { n: Math.round(seconds / 60) });
  return t("剩约 {n} 小时", { n: Math.round(seconds / 3600) });
}
