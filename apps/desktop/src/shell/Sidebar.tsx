/* 侧栏：按「用户要去哪」排。这台电脑 → 传输（进行中、记录）→ 设备（可信设备、附近没配对的、配对新设备）
   → 共享位置（远程工作区一直在，下面列出能打开的文件夹）→ 分隔线下是 AI 与应用、设置；底部是收件开关。
   数量只在有东西时出现：没有就不写「无」「今天 0」这类占位。
   拖文件到在线设备行上会直接发给它（data-device-drop-id，由 AppContext 的拖放处理）。
   顶行 .lights 是窗口拖动区，靠 data-tauri-drag-region="deep" 生效；下面的滚动区和按钮不参与拖动。 */
import { activeGrants } from "../pages/access/grants";
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useAppContext } from "../context/AppContext";
import { useWorkspaceCount } from "../context/workspaceTasks";
import { Art, FolderIc, Ic, Ring, type IconName } from "../ui/icons";
import { cx, useJust } from "../ui/lattice";
import { motionOn, useNav, type PageId } from "./nav";
import {
  buildDevices, crossMode, isActiveTransfer, osLabel, pendingCount, runningCount, selfArt, unpairedNearby
} from "./model";
import type { RemoteShare } from "./remoteShares";
import { guideFacts } from "../pages/welcome/facts";
import { GUIDE_STEPS, stepsDone } from "../pages/welcome/guide";
import { progressPercent } from "../transferProgress";

const glyphStyle: CSSProperties = { width: 30, height: 20, borderRadius: 6, background: "none" };
const Glyph = ({ name }: { name: IconName }) => <span className="icon-tile" style={glyphStyle}><Ic name={name} /></span>;

export const isMac = () => /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
export const keyLabel = (k: string) => (isMac() ? `⌘${k}` : `Ctrl+${k}`);

const CROSS = { off: "跨网关闭", direct: "跨网直连", relay: "跨网经中继" } as const;

export function Sidebar({ shares }: { shares: RemoteShare[] }) {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const navRef = useRef<HTMLElement>(null);
  const indY = useRef<number | null>(null);

  const devices = buildDevices(ctx.trustedDevices, ctx.nearbyDevices);
  const nearby = unpairedNearby(ctx.trustedDevices, ctx.nearbyDevices);
  const [filter, setFilter] = useState<string | null>(null);
  const needle = filter?.trim().toLowerCase() ?? "";
  const matches = (...labels: Array<string | undefined>) => !needle || labels.some(label => label?.toLowerCase().includes(needle));
  const pairedList = devices.filter(device => matches(device.name, device.trusted?.device_name, device.host));
  const nearbyList = nearby.filter(device => matches(device.name, device.host));
  // 配对成功后引导还差一发一收：人还在引导页就不收走入口
  const showGuide = ctx.trustedDevices.length === 0 || nav.page === "welcome" || nav.page === "tour";
  const guideDone = stepsDone(guideFacts(ctx));
  const pending = pendingCount(ctx);
  const running = runningCount(ctx) + useWorkspaceCount();
  const badgeJust = useJust(pending);
  const receiving = ctx.receiveSession !== null;
  const sending = isActiveTransfer(ctx.sendTransferStatus) ? ctx.sendTransferStatus : null;
  const sendingTo = sending ? ctx.sendTargetId : null;
  const bridge = ctx.localBridgeStatus;
  const asking = Boolean(bridge?.pending_authorization);
  const grantedApps = activeGrants(ctx.localBridgeAuthorizations).length;
  const bridgeSub = !bridge?.active ? t("没有运行")
    : asking ? t("有应用申请授权")
      : grantedApps ? t("{n} 个已授权", { n: grantedApps }) : null;

  const current = (id: PageId) => !nav.prefsOpen && (nav.page === id || (id === "pair" && nav.page === "pair-code") || (id === "welcome" && nav.page === "tour") || (id === "history" && nav.page.startsWith("history:")));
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

  const cross = ctx.receiveSession?.irohConnectionCode ? crossMode(ctx.snapshot?.iroh_receive_mode) : "off";
  // 进行中：有事等你决定时亮徽标，只是在传就写个数，什么都没有就不写
  const activityTrail = pending
    ? <span className={`badge${badgeJust}`}>{pending}</span>
    : running ? <span className="trail num">{running}</span> : null;

  return (
    <aside className="sidebar" aria-label={t("位置")} inert={nav.paletteOpen}>
      <div className="lights" data-tauri-drag-region="deep">
        <span className="lights-gap" aria-hidden="true" />
        <span className="brand"><span className="logo-mark" style={{ "--s": "20px", borderRadius: 5 } as CSSProperties} /><span className="wordmark">Neko<b>Lattice</b></span></span>
      </div>
      <nav className="side-scroll" id="side" ref={navRef}>
        {showGuide && item("welcome", <><Glyph name="spark" /><span className="label">{t("开始使用")}</span><span className="trail num">{guideDone} / {GUIDE_STEPS.length}</span></>)}
        <div className="side-h">{t("这台电脑")}</div>
        {item("self", <><Art id={selfArt(ctx.snapshot?.device_identity.platform)} /><span className="label">{ctx.snapshot?.device_name || t("这台电脑")}</span></>)}
        <div className="side-h">{t("传输")}</div>
        {item("activity", <><Glyph name="pulse" /><span className="label">{t("进行中")}</span>{activityTrail}</>)}
        {item("history", <><Glyph name="clock" /><span className="label">{t("记录")}</span></>)}
        <div className="side-h devices-heading">
          <button type="button" onClick={() => nav.openPrefs("devices")} title={t("设备与配对") + " " + keyLabel("2")}>
            {t("设备")}<Ic name="chev" size="xs" />
          </button>
          <button type="button" aria-label={t("筛选设备")} title={t("筛选设备")} aria-expanded={filter !== null}
            onClick={() => setFilter(filter === null ? "" : null)}>
            <Ic name={filter === null ? "search" : "x"} size="xs" />
          </button>
        </div>
        {filter !== null && <input className="device-filter" type="search" autoFocus value={filter}
          aria-label={t("筛选设备")} placeholder={t("设备名称或地址")} onChange={event => setFilter(event.target.value)}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Escape") {
              event.preventDefault();
              setFilter(null);
              navRef.current?.querySelector<HTMLButtonElement>(".devices-heading [aria-expanded]")?.focus();
            }
            if (event.key === "Enter" && pairedList.length + nearbyList.length === 1) {
              event.preventDefault();
              nav.go(pairedList.length ? `dev:${pairedList[0].id}` : `near:${nearbyList[0].id}`);
              setFilter(null);
            }
          }} />}
        {!!needle && !pairedList.length && !nearbyList.length && <p className="side-no-match">{t("没有匹配的设备")}</p>}
        {pairedList.map((device) => item(
          `dev:${device.id}`,
          <>
            <Art id={device.art} />
            <span className="label">{device.name}
              {ctx.dragActive && device.online && <small className="is-drop-hint">{t("松手即发")}</small>}
            </span>
            <span data-trail={device.id}>
              {sending && sendingTo === device.id
                ? <Ring p={progressPercent(sending)} />
                : device.online ? null : <span className="trail">{t("离线")}</span>}
            </span>
          </>,
          device.online ? undefined : "is-off",
          device.online ? device.id : undefined
        ))}
        {nearbyList.map((device) => item(
          `near:${device.id}`,
          <><Art id={osLabel(device.platform) === "Windows" ? "art-monitor" : "art-laptop-air"} /><span className="label">{device.name}<small>{t("在附近 · 未配对")}</small></span><span className="trail trail-pill">{t("配对")}</span></>,
          "is-ghost"
        ))}
        {item("pair", <><Glyph name="plus" /><span className="label">{t("配对新设备")}</span>{ctx.pendingPairingRequest ? <span className="badge">1</span> : null}</>, "is-quiet")}
        <div className="side-h">{t("共享位置")}</div>
        {item("remote", <><Glyph name="screen" /><span className="label">{t("远程工作区")}</span></>)}
        {shares.map((share) => {
          const device = devices.find((d) => d.id === share.deviceId);
          return item(`ws:${share.deviceId}`, <><FolderIc /><span className="label">{share.rootLabel}<small>{device?.name}</small></span></>);
        })}
        <div className="side-sep" />
        {item("access", <><Glyph name="bot" /><span className="label">{t("AI 与应用")}{bridgeSub && <small className={asking ? "is-attn" : undefined}>{bridgeSub}</small>}</span></>)}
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
        <span className="meta">{receiving ? `${t("局域网")} · ${t(CROSS[cross])}` : t("别的设备现在发不过来")}</span>
      </div>
    </aside>
  );
}
