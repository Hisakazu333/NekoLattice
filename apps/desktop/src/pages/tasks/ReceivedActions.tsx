import { useState } from "react";
import { useAppContext } from "../../context/AppContext";
import type { TransferDto } from "../../types";
import { Ic } from "../../ui/icons";
import { SendDialog } from "../../ui/SendDialog";
import { firstReceivedFile } from "./transferStats";

/** Opening a received document is always explicit. The automatic action only reveals the directory. */
export function useOpenReceived() {
  const { t, busy, openPath, transfers } = useAppContext();
  const [selected, ask] = useState<TransferDto | null>(null);
  const file = selected && firstReceivedFile(selected);
  const current = selected && transfers.find(item => item.id === selected.id);
  const close = () => ask(null);
  const prompt = file && current && firstReceivedFile(current) === file ? (
    <SendDialog title={t("打开收到的文件？")} close={close}>
      <bdi className="received-path mono">{file}</bdi>
      <p>{t("只打开你信任的文件。")}</p>
      <div className="confirm-actions">
        <button type="button" className="btn" data-initial="" onClick={close}>{t("取消")}</button>
        <button type="button" className="btn btn--primary" disabled={busy === "open"}
          onClick={() => { close(); void openPath(file); }}>{t("打开文件")}</button>
      </div>
    </SendDialog>
  ) : null;
  return { ask, prompt };
}

export function ReceivedActions({ item, compact }: { item: TransferDto; compact?: boolean }) {
  const ctx = useAppContext();
  const { t } = ctx;
  const { ask, prompt } = useOpenReceived();
  const label = item.file_count > 1 ? t("打开首个文件") : t("打开文件");
  return (
    <div className="received-actions">
      {firstReceivedFile(item) && (
        <button type="button" className={compact ? "btn btn--icon btn--plain" : "btn"}
          disabled={ctx.busy === "open"} aria-label={label} title={label} onClick={() => ask(item)}>
          {compact ? <Ic name="ext" size="sm" /> : label}
        </button>
      )}
      <button type="button" className={compact ? "btn btn--icon btn--plain" : "btn"}
        aria-label={t("打开文件夹")} title={t("打开文件夹")} disabled={ctx.busy === "open"}
        onClick={() => void ctx.openTransferLocation(item)}>
        {compact ? <Ic name="folderOpen" /> : t("打开文件夹")}
      </button>
      {prompt}
    </div>
  );
}
