/* 设备页要的派生数据：和这台设备的往来、正在发给它 / 正在从它那里收的那一项。
   这里只整理 AppContext 里的真实状态，不发命令。 */
import type { AppContextType } from "../../context/appContextTypes";
import type { Translate } from "../../i18n";
import type { PendingReceiveOfferDto, ReceiveReportDto, TransferDto, TransferStatusDto } from "../../types";
import { artFor, isActiveTransfer, osLabel, type DeviceView } from "../../shell/model";

/** 刚完成的传输在卡片上多留一会儿（原型的「刚刚送达」「已收到」） */
export const DONE_WINDOW_MS = 2 * 60 * 1000;

import { isOk } from "../../context/receivedText";
export { isOk, isTextSnippet } from "../../context/receivedText";

export { transferStateText } from "../tasks/historySearch";

/** 发来东西的设备：可信设备用它的页面数据，没配对的就用来件里自报的名字和指纹 */
export function senderView(devices: DeviceView[], offer: PendingReceiveOfferDto | ReceiveReportDto, t: Translate): DeviceView {
  const known = offer.security_mode === "authenticated_encrypted_session"
    && devices.find((item) => item.id === offer.sender_device_id);
  if (known) return known;
  return {
    id: offer.sender_device_id ?? `offer:${offer.transfer_id}`,
    name: offer.sender_device_name || t("未知设备"),
    art: artFor(""),
    os: osLabel(""),
    online: true,
    trusted: null,
    nearby: null,
    host: "",
    port: 0,
    fingerprint: offer.sender_public_key_fingerprint ?? "",
    lastSeenMs: 0
  };
}

/** 和这台设备的往来，新的在前 */
export function peerTransfers(transfers: TransferDto[], id: string): TransferDto[] {
  return transfers
    .filter((item) => item.peer_device_id === id)
    .sort((a, b) => b.created_at_ms - a.created_at_ms);
}

/** 发送目标在宿主命令开始时确定，和用户随后点选的设备分开。 */
export function sendingTarget(ctx: Pick<AppContextType, "sendTargetId">): string | null {
  return ctx.sendTargetId ?? null;
}

/** 发给这台设备的那一项：正在进行，或者刚刚送达 */
export function sendTo(
  ctx: Pick<AppContextType, "sendTargetId" | "sendTransferStatus">,
  id: string,
  now = Date.now()
): TransferStatusDto | null {
  const status = ctx.sendTransferStatus;
  if (!status || sendingTarget(ctx) !== id) return null;
  if (status.phase === "completed") return now - status.updated_at_ms < DONE_WINDOW_MS ? status : null;
  return isActiveTransfer(status) ? status : null;
}

/** 只把当前已确认的来件关联到设备。历史中同名的失败记录不能用来推断来源。 */
export function receivingFrom(
  ctx: Pick<AppContextType, "receiveTransferStatus">, id: string
): TransferStatusDto | null {
  const status = ctx.receiveTransferStatus;
  return isActiveTransfer(status) && status.receive?.sender_device_id === id ? status : null;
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
