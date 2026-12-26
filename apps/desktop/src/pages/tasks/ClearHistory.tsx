import { useState } from "react";
import { useAppContext } from "../../context/AppContext";
import { isActiveTransfer } from "../../shell/model";
import { Ic } from "../../ui/icons";
import { SendDialog } from "../../ui/SendDialog";

/** Capture the confirmed IDs. Receipts arriving while the dialog is open stay in history. */
export function ClearHistory({ compact, disabled }: { compact?: boolean; disabled?: boolean }) {
  const ctx = useAppContext();
  const { t } = ctx;
  const [ids, setIds] = useState<string[] | null>(null);
  const busy = disabled || !!ctx.busy || isActiveTransfer(ctx.sendTransferStatus) || isActiveTransfer(ctx.receiveTransferStatus);
  const close = () => setIds(null);
  const clear = async () => {
    if (ids && !busy && await ctx.clearTransferHistory(ids)) close();
  };
  return (
    <>
      <button type="button" className={compact ? "btn btn--plain btn--icon" : "btn"}
        title={t("清空记录")} aria-label={t("清空记录")} disabled={busy || !ctx.transfers.length}
        onClick={() => setIds(ctx.transfers.map(item => item.id))}>
        {compact ? <Ic name="trash" size="sm" /> : t("清空…")}
      </button>
      {ids && (
        <SendDialog title={t("清空 {n} 条传输记录？", { n: ids.length })} close={close} locked={ctx.busy === "history"}>
          <p>{t("已经收到的文件不受影响，清空后不能恢复")}</p>
          <div className="confirm-actions">
            <button type="button" className="btn" data-initial="" disabled={ctx.busy === "history"} onClick={close}>{t("取消")}</button>
            <button type="button" className="btn btn--danger-solid" disabled={busy} onClick={() => void clear()}>{t("清空记录")}</button>
          </div>
        </SendDialog>
      )}
    </>
  );
}
