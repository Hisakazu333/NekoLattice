/* 原型 historyCard()：和这台设备最近的往来。每行可以右键，或点行尾的「更多」：
   打开位置、重新发送（发出的）、复制收到的文字、删除记录，都是 AppContext 里原有的操作。 */
import { useState } from "react";
import { useAppContext } from "../../context/AppContext";
import { copyTextToClipboard, errorMessage } from "../../context/helpers";
import { fmt, when, type DeviceView } from "../../shell/model";
import { useNav } from "../../shell/nav";
import { invokeCommand } from "../../tauri";
import type { TransferDto } from "../../types";
import { Ic, Thumb } from "../../ui/icons";
import { CtxMenu, type CtxItem } from "./CtxMenu";
import { isOk, isTextSnippet } from "./deviceData";

const SHOWN = 6;

interface MenuState {
  x: number;
  y: number;
  transfer: TransferDto;
  anchor: HTMLElement | null;
}

export function HistoryCard({ device, history }: { device: DeviceView; history: TransferDto[] }) {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const [menu, setMenu] = useState<MenuState | null>(null);

  const copyText = async (transfer: TransferDto) => {
    try {
      const text = await invokeCommand<string>("read_received_text", { transferId: transfer.id });
      await copyTextToClipboard(text);
      nav.toast(t("文本已复制到剪贴板"));
    } catch (error) {
      ctx.setError(errorMessage(error));
    }
  };

  const itemsFor = (transfer: TransferDto): CtxItem[] => [
    { icon: "folderOpen", label: t("打开位置"), run: () => void ctx.openTransferLocation(transfer), disabled: ctx.busy === "open" },
    ...(transfer.direction === "send"
      ? [{ icon: "send", label: t("重新发送"), run: () => void ctx.resendTransfer(transfer), disabled: ctx.busy === "send" || ctx.busy === "resend" } as const]
      : []),
    ...(isTextSnippet(transfer)
      ? [{ icon: "copy", label: t("复制文本到剪贴板"), run: () => void copyText(transfer) } as const]
      : []),
    "-",
    { icon: "trash", label: t("删除记录"), run: () => void ctx.deleteTransfer(transfer), danger: true }
  ];

  const open = (x: number, y: number, transfer: TransferDto, anchor: HTMLElement | null) => {
    if (menu && menu.transfer.id === transfer.id && anchor) { setMenu(null); return; }
    setMenu({ x, y, transfer, anchor });
  };

  return (
    <div className="card">
      <div className="card-h">
        <h2>{t("往来")}<span className="count">{history.length}</span></h2>
        <button type="button" className="btn btn--plain" onClick={() => nav.go("history")}>{t("全部")}</button>
      </div>
      {history.length === 0 && (
        <div className="resolved" style={{ padding: "6px 0 4px" }}>
          <Ic name="clock" size="sm" />{t("还没有和 {name} 互发过", { name: device.name })}
        </div>
      )}
      {history.slice(0, SHOWN).map((transfer) => {
        const out = transfer.direction === "send";
        const name = transfer.root_name || t("未命名传输");
        const meta = transfer.file_count > 1
          ? `${fmt(transfer.total_bytes)} · ${t("{n} 项", { n: transfer.file_count })}`
          : fmt(transfer.total_bytes);
        return (
          <div
            className="list-row"
            key={transfer.id}
            onContextMenu={(event) => { event.preventDefault(); open(event.clientX, event.clientY, transfer, null); }}
          >
            <Thumb name={name} size="sm" />
            <div style={{ minWidth: 0 }}>
              <span className="t">{name}</span>
              <span className="m">
                <span className="dir"><Ic name={out ? "up" : "down"} /></span>
                {t(out ? "发给 {name}" : "来自 {name}", { name: device.name })} · {meta}
              </span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <div className="end"><span>{when(transfer.created_at_ms)}</span><TransferState transfer={transfer} /></div>
              <button
                type="button"
                className="btn btn--plain btn--icon"
                aria-label={t("更多操作")}
                aria-haspopup="menu"
                aria-expanded={menu?.transfer.id === transfer.id}
                onClick={(event) => {
                  const r = event.currentTarget.getBoundingClientRect();
                  open(r.right - 220, r.bottom + 4, transfer, event.currentTarget);
                }}
              >
                <Ic name="more" />
              </button>
            </div>
          </div>
        );
      })}
      {menu && (
        <CtxMenu
          title={menu.transfer.root_name || t("未命名传输")}
          items={itemsFor(menu.transfer)}
          x={menu.x}
          y={menu.y}
          anchor={menu.anchor}
          onClose={(restoreFocus) => { const anchor = menu.anchor; setMenu(null); if (restoreFocus) anchor?.focus(); }}
        />
      )}
    </div>
  );
}

function TransferState({ transfer }: { transfer: TransferDto }) {
  const { t } = useAppContext();
  if (isOk(transfer.status)) return <span className="state-ok"><Ic name="check" size="xs" />{t("已校验")}</span>;
  if (transfer.status === "failed") {
    return <span className="state-bad" title={transfer.error_message ?? undefined}><Ic name="alert" size="xs" />{t("失败")}</span>;
  }
  if (transfer.status === "cancelled") return <span>{t("已取消")}</span>;
  if (transfer.status === "transferring" || transfer.status === "awaiting_approval") return <span>{t("进行中")}</span>;
  return <span>{transfer.status}</span>;
}
