/* 引导走到哪一步、连线台演哪一段，都从真实状态推出来。这里没有界面，方便单独测试。
   六步：建文件夹 → 打开收件 → 找到设备 → 配对 → 发第一个 → 收第一个。 */
import type { TransferDto, TrustedDeviceDto } from "../../types";
import { isOk } from "../../context/receivedText.ts";

/** 只算和现在配对的这台、配对之后成功的往来 */
export function deliveredSincePairing(transfers: TransferDto[], peer: TrustedDeviceDto | null | undefined, direction: "send" | "receive") {
  return !!peer && transfers.some(item => item.direction === direction && item.peer_device_id === peer.device_id
    && item.updated_at_ms >= peer.paired_at_ms && isOk(item.status));
}

export const GUIDE_STEPS = ["folder", "receive", "find", "pair", "send", "get"] as const;
export type StepId = (typeof GUIDE_STEPS)[number];
export type GuideStep = StepId | "done";

export interface GuideFacts {
  /** 收件文件夹在磁盘上了 */
  folder: boolean;
  /** 收件开着 */
  receiving: boolean;
  /** 允许附近的设备发现这台电脑 */
  visible: boolean;
  /** 附近有没配对的设备，或者有设备发来了配对请求 */
  found: boolean;
  /** 至少有一台可信设备 */
  paired: boolean;
  /** 配对后成功发出过一次 */
  sent: boolean;
  /** 配对后成功收到过一次 */
  got: boolean;
}

/** 真实进度停在哪一步。配对过就只差一发一收；没配对时先有文件夹、对方看得到这台电脑，再谈找设备和配对。 */
export function guideStep(facts: GuideFacts): GuideStep {
  if (facts.paired) return !facts.sent ? "send" : !facts.got ? "get" : "done";
  if (!facts.folder) return "folder";
  if (!facts.receiving || !facts.visible) return "receive";
  return facts.found ? "pair" : "find";
}

/** 每一步现在算不算做到了 */
export function stepPassed(step: GuideStep, facts: GuideFacts): boolean {
  switch (step) {
    case "folder": return facts.folder;
    case "receive": return facts.receiving && facts.visible;
    case "find": return facts.paired || facts.found;
    case "pair": return facts.paired;
    case "send": return facts.sent;
    case "get": return facts.got;
    case "done": return guideStep(facts) === "done";
  }
}

/** 已经做到几步，侧栏和进度条用 */
export function stepsDone(facts: GuideFacts): number {
  return GUIDE_STEPS.filter((step) => stepPassed(step, facts)).length;
}

/** 走过的步骤能点回去看，还没走到的不能提前点 */
export function canOpen(step: StepId, facts: GuideFacts): boolean {
  const real = guideStep(facts);
  return real === "done" || GUIDE_STEPS.indexOf(step) <= GUIDE_STEPS.indexOf(real);
}

/** 回看时点「下一步」：一步步往后翻，追上真实进度就返回 null，跟着真实进度走 */
export function nextStep(from: StepId, facts: GuideFacts): StepId | null {
  const real = guideStep(facts);
  // 都走完时最后一步和收尾是同一个画面，不重复停
  const at = real === "done" ? GUIDE_STEPS.length - 1 : GUIDE_STEPS.indexOf(real);
  const next = GUIDE_STEPS.indexOf(from) + 1;
  return next < at ? GUIDE_STEPS[next] : null;
}

/** 连线台演哪一段：文件夹、没通、正在找、找到了、核对配对码、连上了、对方离线、正在发、等对方发、正在收、送到了 */
export type LinkKind = "folder" | "off" | "search" | "found" | "code" | "linked" | "away" | "send" | "wait" | "take" | "done";

export function linkKind(step: GuideStep, now: {
  code: boolean;
  online: boolean;
  sending: boolean;
  taking?: boolean;
  /** 收件关着：等对方发的那一步收不到 */
  closed?: boolean;
  /** 回看已经做到的一步 */
  passed?: boolean;
}): LinkKind {
  const near = now.online ? "linked" : "away";
  switch (step) {
    case "folder": return "folder";
    case "receive": return now.passed ? "search" : "off";
    case "find": return now.passed ? "found" : "search";
    case "pair": return now.code ? "code" : now.passed ? near : "found";
    case "send": return now.sending ? "send" : near;
    case "get":
      if (now.taking) return "take";
      if (now.passed) return "done";
      return now.closed ? "off" : now.online ? "wait" : "away";
    case "done": return now.sending ? "send" : now.taking ? "take" : "done";
  }
}
