/* 「收完后打开所在文件夹」：设置里打开后，每收完一批（宿主给出新的 receiveReport）就打开一次它的位置。
   应用刚启动时已有的那份报告不算新的，不会一打开就弹访达；同一批只打开一次。 */
import { useEffect, useRef } from "react";
import type { AppContextType } from "../context/appContextTypes";
import { useLocalPrefs } from "../prefs/localPrefs";

export function useOpenAfterReceive(ctx: Pick<AppContextType, "receiveReport" | "reportsReady" | "transfers" | "openTransferLocation">) {
  const { openAfterReceive } = useLocalPrefs();
  const reportId = ctx.receiveReport?.history_id ?? null;
  const seen = useRef<string | null | undefined>(undefined);
  const { transfers, openTransferLocation } = ctx;

  useEffect(() => {
    if (!ctx.reportsReady) return;
    // 第一次拿到的报告是启动前就收完的，只记下来
    if (seen.current === undefined) { seen.current = reportId; return; }
    if (!reportId || reportId === seen.current) return;
    const transfer = transfers.find((item) => item.id === reportId);
    // 记录还没刷新进来就等下一轮
    if (!transfer) return;
    seen.current = reportId;
    if (openAfterReceive) void openTransferLocation(transfer);
  }, [ctx.reportsReady, reportId, transfers, openAfterReceive, openTransferLocation]);
}
