import type { Translate } from "../../i18n";
import type { TransferDto, TransferSecurityMode } from "../../types";
import { isOk } from "../../context/receivedText.ts";

export function transferStateText(transfer: TransferDto): string {
  if (isOk(transfer.status)) return "已校验";
  if (transfer.status === "failed") return "失败";
  if (transfer.status === "cancelled") return "已取消";
  if (transfer.status === "declined") return transfer.direction === "receive" ? "你拒绝了" : "对方拒绝";
  return "进行中";
}

export function securityText(mode: TransferSecurityMode | null): string {
  switch (mode) {
    case "authenticated_encrypted_session": return "已认证加密";
    case "encrypted_session": return "已加密";
    case "legacy_plain": return "未加密";
    default: return "";
  }
}

export function matchesHistory(query: string, parts: (string | null | undefined)[]) {
  const haystack = parts.join(" ").normalize("NFKC").toLowerCase();
  return query.normalize("NFKC").trim().toLowerCase().split(/\s+/).every(term => haystack.includes(term));
}

export function matchesTransfer(query: string, item: TransferDto, peer: string, t: Translate): boolean {
  if (!query.trim()) return true;
  const state = transferStateText(item);
  const mode = securityText(item.security_mode);
  return matchesHistory(query, [
    item.id?.startsWith("workspace-") ? t("工作区") : null,
    item.root_name, item.peer_name, peer, item.target_host, item.status,
    state, t(state), mode, mode && t(mode), item.direction, t(item.direction === "send" ? "发给 {name}" : "来自 {name}", { name: peer })
  ]);
}
