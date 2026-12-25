/* 一条传输记录的状态标签和「更多」菜单：设备页的往来和「记录」页共用。
   菜单里都是 AppContext 原有的操作：打开位置、重新发送（发出的）、复制收到的文字、删除记录。 */
import { useState, type MouseEvent, type ReactNode } from "react";
import { useAppContext } from "../../context/AppContext";
import { copyTextToClipboard, errorMessage } from "../../context/helpers";
import { useNav } from "../../shell/nav";
import { invokeCommand } from "../../tauri";
import type { TransferDto } from "../../types";
import { Ic } from "../../ui/icons";
import { CtxMenu, type CtxItem } from "../device/CtxMenu";
import { useOpenReceived } from "./ReceivedActions";
import { firstReceivedFile } from "./transferStats";
import { securityText } from "./historySearch";
import { isOk, isTextSnippet, transferStateText } from "../device/deviceData";

export function SecurityLabel({ transfer }: { transfer: Pick<TransferDto, "security_mode"> }) {
  const { t } = useAppContext();
  const label = securityText(transfer.security_mode);
  if (!label) return null;
  const plain = transfer.security_mode === "legacy_plain";
  return <span className={plain ? "security-label is-plain" : "security-label"} title={t(label)}>
    <Ic name={plain ? "alert" : "lock"} size="xs" />{t(label)}
  </span>;
}

export function TransferState({ transfer }: { transfer: TransferDto }) {
  const { t } = useAppContext();
  const text = t(transferStateText(transfer));
  if (isOk(transfer.status)) return <span className="state-ok"><Ic name="check" size="xs" />{text}</span>;
  if (transfer.status === "failed") {
    return <span className="state-bad" title={transfer.error_message ? t(transfer.error_message) : undefined}><Ic name="alert" size="xs" />{text}</span>;
  }
  if (transfer.status === "declined") return <span className="state-bad"><Ic name="x" size="xs" />{text}</span>;
  return <span>{text}</span>;
}

interface MenuState {
  x: number;
  y: number;
  transfer: TransferDto;
  anchor: HTMLElement | null;
}

/** 返回打开菜单的两个入口（右键、行尾按钮）和要渲染的菜单 */
export function useTransferMenu() {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const [menu, setMenu] = useState<MenuState | null>(null);
  const { ask, prompt } = useOpenReceived();

  const copyText = async (transfer: TransferDto) => {
    try {
      const text = await invokeCommand<string>("read_received_text", { transferId: transfer.id });
      await copyTextToClipboard(text);
      nav.toast(t("文本已复制到剪贴板"));
    } catch (error) {
      ctx.setError(errorMessage(error));
    }
  };

  const resend = (transfer: TransferDto) => {
    const peer = ctx.trustedDevices.find(device => device.device_id === transfer.peer_device_id);
    // One-off codes and old addresses are not durable identities. Reuse the file
    // list, but have the user choose a recipient or paste a fresh receive code.
    if (!peer || peer.paired_at_ms > transfer.created_at_ms || transfer.target_host?.endsWith(":0")) {
      ctx.composer.open({ paths: transfer.source_paths });
      return;
    }
    void ctx.resendTransfer(transfer);
  };

  const itemsFor = (transfer: TransferDto): CtxItem[] => [
    ...(firstReceivedFile(transfer) ? [{
      icon: "ext", label: t(transfer.file_count > 1 ? "打开首个文件" : "打开文件"),
      run: () => ask(transfer), disabled: ctx.busy === "open"
    } as const] : []),
    ...(!transfer.id.startsWith("workspace-") || transfer.receive_dir
      ? [{ icon: "folderOpen", label: t("打开位置"), run: () => void ctx.openTransferLocation(transfer), disabled: ctx.busy === "open" } as const] : []),
    ...(transfer.direction === "send" && !transfer.id.startsWith("workspace-")
      ? [{ icon: "send", label: t("重新发送"), run: () => resend(transfer), disabled: ctx.busy !== null || !transfer.source_paths.length } as const]
      : []),
    ...(isTextSnippet(transfer)
      ? [{ icon: "copy", label: t("复制文本到剪贴板"), run: () => void copyText(transfer) } as const]
      : []),
    ...(!transfer.id.startsWith("workspace-") || transfer.receive_dir ? ["-" as const] : []),
    { icon: "trash", label: t("删除记录"), run: () => void ctx.deleteTransfer(transfer), danger: true }
  ];

  const open = (x: number, y: number, transfer: TransferDto, anchor: HTMLElement | null) => {
    if (menu && menu.transfer.id === transfer.id && anchor) { setMenu(null); return; }
    setMenu({ x, y, transfer, anchor });
  };

  const rowProps = (transfer: TransferDto) => ({
    onContextMenu: (event: MouseEvent) => { event.preventDefault(); open(event.clientX, event.clientY, transfer, null); }
  });

  const moreButton = (transfer: TransferDto): ReactNode => (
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
  );

  const rendered = menu ? (
    <CtxMenu
      title={menu.transfer.root_name || t("未命名传输")}
      items={itemsFor(menu.transfer)}
      x={menu.x}
      y={menu.y}
      anchor={menu.anchor}
      onClose={(restoreFocus) => { const anchor = menu.anchor; setMenu(null); if (restoreFocus) anchor?.focus(); }}
    />
  ) : null;

  return { rowProps, moreButton, menu: prompt ?? rendered };
}
