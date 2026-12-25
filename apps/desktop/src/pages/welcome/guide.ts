import type { TransferDto, TrustedDeviceDto } from "../../types";
import { isOk } from "../../context/receivedText.ts";

/** Only deliveries to the currently paired peer, after that pairing, count. */
export function deliveredSincePairing(transfers: TransferDto[], peer?: TrustedDeviceDto | null) {
  return !!peer && transfers.some(item => item.direction === "send" && item.peer_device_id === peer.device_id
    && item.updated_at_ms >= peer.paired_at_ms && isOk(item.status));
}

/* 引导走到哪一步、中间那条线画成什么样，都从真实状态推出来。这里没有界面，方便单独测试。 */

export const GUIDE_STEPS = ["receive", "find", "pair", "send"] as const;
export type GuideStep = (typeof GUIDE_STEPS)[number] | "done";

export interface GuideFacts {
  /** 收件开着 */
  receiving: boolean;
  /** 允许附近的设备发现这台电脑 */
  visible: boolean;
  /** 附近有没配对的设备，或者有设备发来了配对请求 */
  found: boolean;
  /** 至少有一台可信设备 */
  paired: boolean;
  /** 记录里有一次成功发出 */
  sent: boolean;
}

/** 配对过就只差发文件；没配对时先保证对方看得到这台电脑，再谈找设备和配对。 */
export function guideStep(facts: GuideFacts): GuideStep {
  if (facts.paired) return facts.sent ? "done" : "send";
  if (!facts.receiving || !facts.visible) return "receive";
  return facts.found ? "pair" : "find";
}

/** 已经走完几步，侧栏和进度格用 */
export function stepsDone(step: GuideStep): number {
  return step === "done" ? GUIDE_STEPS.length : GUIDE_STEPS.indexOf(step);
}

/** 连线台演哪一段：没通、正在找、找到了、核对配对码、连上了、对方离线、正在发、送到了 */
export type LinkKind = "off" | "search" | "found" | "code" | "linked" | "away" | "send" | "done";

export function linkKind(step: GuideStep, now: { code: boolean; online: boolean; sending: boolean }): LinkKind {
  if (step === "receive") return "off";
  if (step === "find") return "search";
  if (step === "pair") return now.code ? "code" : "found";
  if (now.sending) return "send";
  if (step === "done") return "done";
  return now.online ? "linked" : "away";
}

const SETTLED_KEY = "nekolattice.guide";

/** 引导已经了结：配对过，或者用户选了先跳过。之后启动不再自动停在这一页。 */
export function guideSettled(): boolean {
  try { return localStorage.getItem(SETTLED_KEY) === "1"; } catch { return false; }
}

export function settleGuide() {
  try { localStorage.setItem(SETTLED_KEY, "1"); } catch { /* 存不下就每次启动再看一次真实状态 */ }
}
