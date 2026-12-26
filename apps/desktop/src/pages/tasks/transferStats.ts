import type { TransferDto } from "../../types";
import { isOk } from "../../context/receivedText.ts";

type LogRow = Pick<TransferDto, "direction" | "created_at_ms" | "updated_at_ms" | "transferred_bytes">;

export function startOfWeek(now: number) {
  const date = new Date(now);
  date.setDate(date.getDate() - (date.getDay() + 6) % 7);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

/** The weekly view includes attempts and actual bytes moved. The last contact can be older. */
export function weeklyTransfers(rows: readonly LogRow[], now = Date.now()) {
  const monday = startOfWeek(now);
  const week = { sent: 0, received: 0, bytes: 0, lastMs: 0 };
  for (const row of rows) {
    if (row.created_at_ms > now) continue;
    week.lastMs = Math.max(week.lastMs, row.updated_at_ms);
    if (row.created_at_ms < monday) continue;
    if (row.direction === "receive") week.received++;
    else if (row.direction === "send") week.sent++;
    week.bytes += row.transferred_bytes;
  }
  return week;
}

/** History counts delivered bytes only. A failed attempt followed by a retry must not count twice. */
export function transferTotals(rows: readonly Pick<TransferDto, "status" | "total_bytes">[]) {
  const totals = { succeeded: 0, failed: 0, bytes: 0 };
  for (const row of rows) {
    if (isOk(row.status)) {
      totals.succeeded++;
      totals.bytes += row.total_bytes;
    } else if (row.status === "failed") totals.failed++;
  }
  return totals;
}

export function firstReceivedFile(row: Pick<TransferDto, "direction" | "status" | "received_paths">) {
  if (row.direction !== "receive" || !isOk(row.status)) return null;
  return row.received_paths[0] || null;
}
