/* 界面要的派生数据：把 AppContext 里的可信设备、附近设备、传输状态整理成原型页面用的样子。
   这里只做整理，不发命令；在线与否只看本机是否在局域网里发现了它。 */
import type { AppContextType } from "../context/appContextTypes";
import type { DeviceDto, TransferDto, TransferStatusDto, TrustedDeviceDto } from "../types";
import type { ArtId } from "../ui/icons";
import { isPendingInboxBundle } from "../bundleState";
import { isTransferActivePhase } from "../context/helpers";

export interface DeviceView {
  id: string;
  name: string;
  art: ArtId;
  /** 系统名，例如 macOS、Windows */
  os: string;
  online: boolean;
  trusted: TrustedDeviceDto | null;
  /** 在局域网里发现的那一条；发送、配对都要用它 */
  nearby: DeviceDto | null;
  host: string;
  port: number;
  fingerprint: string;
  lastSeenMs: number;
}

export function osLabel(platform: string): string {
  const p = (platform || "").toLowerCase();
  if (p.includes("mac") || p.includes("darwin")) return "macOS";
  if (p.includes("win")) return "Windows";
  if (p.includes("ios") || p.includes("iphone") || p.includes("ipad")) return "iOS";
  if (p.includes("android")) return "Android";
  if (p.includes("harmony")) return "OpenHarmony";
  if (p.includes("linux")) return "Linux";
  return platform || "";
}

/** 插画按系统挑：Mac 笔记本、Windows 显示器、Linux 主机 */
export function artFor(platform: string): ArtId {
  const os = osLabel(platform);
  if (os === "macOS") return "art-laptop-pro";
  if (os === "Windows") return "art-monitor";
  if (os === "Linux") return "art-tower";
  return "art-laptop-air";
}

export function selfArt(platform: string | undefined): ArtId {
  return platform ? artFor(platform) : "art-laptop-pro";
}

export function trustedName(device: TrustedDeviceDto): string {
  return device.alias?.trim() || device.device_name;
}

export function buildDevices(trusted: TrustedDeviceDto[], nearby: DeviceDto[]): DeviceView[] {
  return trusted.map((device) => {
    const seen = nearby.find((item) => item.id === device.device_id) ?? null;
    return {
      id: device.device_id,
      name: trustedName(device),
      art: artFor(device.platform),
      os: osLabel(device.platform),
      online: seen !== null,
      trusted: device,
      nearby: seen,
      host: seen?.host ?? device.host,
      port: seen?.port ?? device.port,
      fingerprint: device.public_key_fingerprint,
      lastSeenMs: device.last_seen_at_ms
    };
  });
}

/** 附近但还没配对的设备，侧栏「在附近」和配对页用 */
export function unpairedNearby(trusted: TrustedDeviceDto[], nearby: DeviceDto[]): DeviceDto[] {
  const known = new Set(trusted.map((device) => device.device_id));
  return nearby.filter((device) => !known.has(device.id) && device.trust_state.toLowerCase() !== "trusted");
}

export function useDeviceViews(ctx: Pick<AppContextType, "trustedDevices" | "nearbyDevices">): DeviceView[] {
  return buildDevices(ctx.trustedDevices, ctx.nearbyDevices);
}

/** 传输还在进行（等对方确认、重试、传输、校验）；阶段名单在 context/helpers 里和宿主对齐 */
export function isActiveTransfer(status: TransferStatusDto | null | undefined): status is TransferStatusDto {
  return Boolean(status && isTransferActivePhase(status.phase));
}

/** 等你决定：来件、配对请求、应用发来的操作、待导入的资料包 */
export function pendingCount(ctx: AppContextType): number {
  return (ctx.pendingReceiveOffer ? 1 : 0)
    + (ctx.pendingPairingRequest ? 1 : 0)
    + ctx.localBridgePendingActions.length
    + ctx.stagedBundles.filter(isPendingInboxBundle).length
    + (ctx.localBridgeStatus?.pending_authorization_client ? 1 : 0);
}

/** 正在运行：正在发、正在收、排队等发的 */
export function runningCount(ctx: AppContextType): number {
  return (isActiveTransfer(ctx.sendTransferStatus) ? 1 : 0)
    + (isActiveTransfer(ctx.receiveTransferStatus) ? 1 : 0)
    + ctx.sendQueue.filter((entry) => !entry.inFlight).length;
}

export function startOfToday(now = Date.now()): number {
  const day = new Date(now);
  day.setHours(0, 0, 0, 0);
  return day.getTime();
}

export function todayCount(transfers: TransferDto[]): number {
  const from = startOfToday();
  return transfers.filter((item) => item.created_at_ms >= from).length;
}

const MB = 1024 * 1024;
export function fmt(b: number): string {
  if (b < 1024) return `${Math.round(b)} B`;
  if (b < MB) return `${Math.round(b / 1024)} KB`;
  if (b < 1024 * MB) return `${(b / MB).toFixed(1)} MB`;
  return `${(b / 1024 / MB).toFixed(2)} GB`;
}

/** 翻译函数：页面传 ctx.t 进来；不传就原样返回中文（测试和不在界面里的地方用） */
export type Tr = (text: string, vars?: Record<string, string | number>) => string;
const plain: Tr = (text, vars) => text.replace(/\{(\w+)\}/g, (_, key: string) => String(vars?.[key] ?? ""));

const WEEKDAYS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

/** 时间写法：今天写 HH:MM，昨天写「昨天」，一周内写周几，再早写日期 */
export function when(ms: number, t: Tr = plain, now = Date.now()): string {
  if (!ms) return "";
  const today = startOfToday(now);
  const d = new Date(ms);
  if (ms >= today) return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  if (ms >= today - 86400000) return t("昨天");
  if (ms >= today - 6 * 86400000) return t(WEEKDAYS[d.getDay()]);
  return t("{m}月{d}日", { m: d.getMonth() + 1, d: d.getDate() });
}

/** 记录按天分组用的标题：今天 / 昨天 / 几月几日 */
export function dayLabel(ms: number, t: Tr = plain, now = Date.now()): string {
  const today = startOfToday(now);
  if (ms >= today) return t("今天");
  if (ms >= today - 86400000) return t("昨天");
  const d = new Date(ms);
  return t("{m}月{d}日", { m: d.getMonth() + 1, d: d.getDate() });
}

/** 多久以前：刚刚 / N 分钟前 / N 小时前 / N 天前 */
export function ago(ms: number, t: Tr = plain, now = Date.now()): string {
  if (!ms) return "";
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return t("刚刚");
  if (s < 3600) return t("{n} 分钟前", { n: Math.round(s / 60) });
  if (s < 86400) return t("{n} 小时前", { n: Math.round(s / 3600) });
  return t("{n} 天前", { n: Math.round(s / 86400) });
}

/** 跨网收件方式：设置里存的是 off / direct / relay */
export type CrossMode = "off" | "direct" | "relay";
export function crossMode(snapshotMode: string | undefined): CrossMode {
  return snapshotMode === "direct" || snapshotMode === "relay" ? snapshotMode : "off";
}

/** 指纹按 4 位一组显示 */
export function groupFingerprint(fp: string): string {
  const clean = (fp || "").replace(/[^0-9a-z]/gi, "").toUpperCase();
  return clean.slice(0, 16).replace(/(.{4})(?=.)/g, "$1 ");
}
