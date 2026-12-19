/* 侧栏：照原型 renderSide()。这台电脑 → 任务 → 设备（含附近未配对）→ 共享位置 → 能力 → 接入 → 设置，
   底部是收件开关和端口。拖文件到在线设备行上会直接发给它（data-device-drop-id，由 AppContext 的拖放处理）。 */
import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { useAppContext } from "../context/AppContext";
import { Art, FolderIc, Ic, Ring, type IconName } from "../ui/icons";
import { cx, useJust } from "../ui/lattice";
import { motionOn, useNav, type PageId } from "./nav";
import {
  buildDevices, crossMode, isActiveTransfer, osLabel, pendingCount, runningCount, selfArt, todayCount, unpairedNearby
} from "./model";
import type { RemoteShare } from "./remoteShares";
import { progressPercent } from "../transferProgress";

const glyphStyle: CSSProperties = { width: 30, height: 20, borderRadius: 6, background: "none" };
const Glyph = ({ name }: { name: IconName }) => <span className="icon-tile" style={glyphStyle}><Ic name={name} /></span>;

export const isMac = () => /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
export const keyLabel = (k: string) => (isMac() ? `⌘${k}` : `Ctrl+${k}`);

export function Sidebar({ shares }: { shares: RemoteShare[] }) {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const navRef = useRef<HTMLElement>(null);
  const indY = useRef<number | null>(null);

  const devices = buildDevices(ctx.trustedDevices, ctx.nearbyDevices);
  const nearby = unpairedNearby(ctx.trustedDevices, ctx.nearbyDevices);
  const firstRun = ctx.trustedDevices.length === 0;
  const pending = pendingCount(ctx);
  const running = runningCount(ctx);
  const badgeJust = useJust(pending);
  const receiving = ctx.receiveSession !== null;
  const sending = isActiveTransfer(ctx.sendTransferStatus) ? ctx.sendTransferStatus : null;
  const sendingTo = sending ? ctx.selectedDeviceId : null;
  const grantedApps = ctx.localBridgeAuthorizations.length;
  const bridgeOn = ctx.localBridgeStatus?.active ?? false;

  const current = (id: PageId) => !nav.prefsOpen && (nav.page === id || (id === "history" && nav.page.startsWith("history:")));
  const item = (id: PageId, inner: ReactNode, cls?: string, dropId?: string) => (
    <button
      key={id}
      type="button"
      className={cx("side-item", cls)}
      aria-current={current(id) ? "page" : undefined}
      data-device-drop-id={dropId}
      onClick={() => nav.go(id)}
    >
      {inner}
    </button>
  );

  useLayoutEffect(() => {
    const el = navRef.current;
    const ind = el?.querySelector<HTMLElement>(".side-ind");
    const cur = el?.querySelector<HTMLElement>('.side-item[aria-current="page"]');
    if (!ind) return;
    if (!cur) { ind.hidden = true; indY.current = null; return; }
    ind.hidden = false;
    const y = cur.offsetTop + (cur.offsetHeight - 16) / 2;
    const from = indY.current;
    indY.current = y;
    ind.style.transition = "none";
    ind.style.transform = `translateY(${from ?? y}px)`;
    if (from == null || from === y || !motionOn()) { ind.style.transform = `translateY(${y}px)`; return; }
    ind.getBoundingClientRect();
    ind.style.transition = "transform var(--d3) var(--ease)";
    ind.style.transform = `translateY(${y}px)`;
  });

  const nearbyItems = nearby.map((device) => item(
    `near:${device.id}`,
    <><Art id={osLabel(device.platform) === "Windows" ? "art-monitor" : "art-laptop-air"} /><span className="label">{device.name}<small>{t("在附近 · 未配对")}</small></span><span className="trail trail-pill">{t("配对")}</span></>,
    "is-ghost"
  ));

  const cross = crossMode(ctx.snapshot?.iroh_receive_mode);
  const port = ctx.snapshot?.receive_port ?? ctx.bindPort;

  return (
    <aside className="sidebar" aria-label={t("位置")}>
      <div className="lights">
        <span className="lights-gap" aria-hidden="true" />
        <span className="brand"><span className="logo-mark" style={{ "--s": "20px", borderRadius: 5 } as CSSProperties} /><span className="wordmark">Neko<b>Lattice</b></span></span>
      </div>
      <nav className="side-scroll" id="side" ref={navRef}>
        {firstRun && item("welcome", <><Glyph name="spark" /><span className="label">{t("开始使用")}</span><span className="trail">{welcomeDone(ctx)} / 3</span></>)}
        <div className="side-h">{t("这台电脑")}</div>
        {item("self", <><Art id={selfArt(ctx.snapshot?.device_identity.platform)} /><span className="label">{ctx.snapshot?.device_name || t("这台电脑")}<small>{t(receiving ? "收件已开" : "收件已关")}</small></span></>)}
        <div className="side-h">{t("任务")}</div>
        {item("activity", <><Glyph name="inbox" /><span className="label">{t("等你决定")}</span>{pending ? <span className={`badge${badgeJust}`}>{pending}</span> : <span className="trail">{t("无")}</span>}</>)}
        {item("running", <><Glyph name="pulse" /><span className="label">{t("正在运行")}</span><span className="trail">{running || t("无")}</span></>)}
        {item("history", <><Glyph name="clock" /><span className="label">{t("记录")}</span><span className="trail">{ctx.transfers.length ? t("今天 {n}", { n: todayCount(ctx.transfers) }) : t("无")}</span></>)}
        <div className="side-h">{t("设备")}</div>
        {firstRun && nearby.length === 0 && <p className="side-empty">{t("还没有可信设备")}</p>}
        {devices.map((device) => item(
          `dev:${device.id}`,
          <>
            <Art id={device.art} />
            <span className="label">{device.name}</span>
            <span data-trail={device.id}>
              {sending && sendingTo === device.id
                ? <Ring p={progressPercent(sending)} />
                : device.online ? null : <span className="trail">{t("离线")}</span>}
            </span>
          </>,
          device.online ? undefined : "is-off",
          device.online ? device.id : undefined
        ))}
        {nearbyItems.length > 0 && !firstRun && <div className="side-h">{t("在附近")}</div>}
        {nearbyItems}
        {!firstRun && shares.length > 0 && <div className="side-h">{t("共享位置")}</div>}
        {!firstRun && shares.map((share) => {
          const device = devices.find((d) => d.id === share.deviceId);
          return item(`ws:${share.deviceId}`, <><FolderIc /><span className="label">{share.rootLabel}<small>{device?.name}</small></span></>);
        })}
        {!firstRun && <>
          <div className="side-h">{t("能力")}</div>
          {item("caps", <><Glyph name="chip" /><span className="label">{t("算力与工具")}<small>{t("规划中")}</small></span></>)}
          <div className="side-h">{t("接入")}</div>
          {item("access", <><Glyph name="bot" /><span className="label">{t("AI 与应用")}<small>{bridgeOn ? t("{n} 个已授权", { n: grantedApps }) : t("本机接入已关")}</small></span></>)}
        </>}
        <div className="side-sep" />
        <button type="button" className="side-item" aria-current={nav.prefsOpen ? "page" : undefined} onClick={() => nav.openPrefs("general")}>
          <Glyph name="gear" /><span className="label">{t("设置")}</span><kbd>{keyLabel(",")}</kbd>
        </button>
        <i className="side-ind" aria-hidden="true" />
      </nav>
      <div className="side-foot">
        <div className="row" style={{ minHeight: 0 }}>
          <span style={{ display: "flex", alignItems: "center", gap: 7, fontWeight: 600, color: receiving ? "var(--ok)" : "var(--text-2)" }}>
            <span className={cx("dot", receiving && "dot--live")} />{t(receiving ? "正在收件" : "收件已关")}
          </span>
          <button
            type="button"
            className="switch"
            role="switch"
            aria-checked={receiving}
            aria-label={t("本机收件")}
            disabled={ctx.busy === "receive" || ctx.busy === "stop-receive"}
            onClick={() => void (receiving ? ctx.stopReceive() : ctx.startReceive())}
          />
        </div>
        <span className="meta">{t("局域网")} <span className="num">:{port}</span> · {t({ off: "跨网关闭", direct: "跨网直连", relay: "跨网经中继" }[cross])}</span>
      </div>
    </aside>
  );
}

/** 首次打开的三步：起好名字（一直算完成）、打开收件、配对第一台设备 */
/** 开始使用的三步各自读真实状态：宿主给出了设备名、收件开着、至少有一台可信设备 */
export function welcomeDone(ctx: { snapshot: { device_name: string } | null; receiveSession: unknown; trustedDevices: unknown[] }): number {
  return (ctx.snapshot?.device_name ? 1 : 0) + (ctx.receiveSession ? 1 : 0) + (ctx.trustedDevices.length > 0 ? 1 : 0);
}
