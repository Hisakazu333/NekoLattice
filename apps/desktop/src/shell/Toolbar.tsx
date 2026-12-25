/* 工具栏：后退 / 前进、页面标题和一行状态、⌘K 搜索、发送。副标题只写当前状态，不写口号。 */
import { useAppContext } from "../context/AppContext";
import { Ic } from "../ui/icons";
import { useNav } from "./nav";
import { buildDevices, crossMode, osLabel, pendingCount, runningCount, unpairedNearby } from "./model";
import type { RemoteShare } from "./remoteShares";
import { keyLabel } from "./Sidebar";
import { pickAndSend } from "./actions";

export function Toolbar({ shares, onSend }: { shares: RemoteShare[]; onSend: () => void }) {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const devices = buildDevices(ctx.trustedDevices, ctx.nearbyDevices);
  const pending = pendingCount(ctx);
  const running = runningCount(ctx);

  let title = "";
  let sub = "";
  if (nav.prefsOpen) {
    title = t("设置");
    sub = ctx.appVersion ? `NekoLattice ${ctx.appVersion}` : "NekoLattice";
  } else if (nav.page.startsWith("dev:")) {
    const device = devices.find((d) => `dev:${d.id}` === nav.page);
    title = device?.name ?? t("设备");
    sub = device ? `${device.os}${device.online ? "" : ` · ${t("离线")}`}` : "";
  } else if (nav.page.startsWith("near:")) {
    const device = unpairedNearby(ctx.trustedDevices, ctx.nearbyDevices).find((d) => `near:${d.id}` === nav.page);
    title = device?.name ?? t("配对新设备");
    sub = device ? `${osLabel(device.platform)} · ${t("在附近 · 未配对")}` : "";
  } else if (nav.page.startsWith("ws:")) {
    const id = nav.page.slice(3);
    const share = shares.find((s) => s.deviceId === id);
    title = share?.rootLabel ?? t("共享文件夹");
    const device = devices.find(d => d.id === id);
    sub = device ? t("{name} 的共享文件夹", { name: device.name }) : t("找不到这台设备");
  } else {
    const receiving = ctx.receiveSession !== null;
    const cross = ctx.receiveSession?.irohConnectionCode ? crossMode(ctx.snapshot?.iroh_receive_mode) : "off";
    const selfSub = !receiving ? t("收件已关")
      : cross === "off" ? t("收件已开 · 局域网") : t("收件已开 · 局域网和跨网");
    const activitySub = pending ? t("{n} 项等你决定", { n: pending }) : running ? t("{n} 项在传", { n: running }) : "";
    const bridge = ctx.localBridgeStatus;
    const titles: Record<string, [string, string]> = {
      welcome: [t("开始使用"), ""],
      self: [ctx.snapshot?.device_name || t("这台电脑"), selfSub],
      activity: [t("进行中"), activitySub],
      history: [t("记录"), ""],
      access: [t("AI 与应用"), bridge?.active ? t("只接受这台电脑上的应用") : t("没有运行")],
      caps: [t("算力与工具"), t("规划中")],
      pair: [t("配对新设备"), ""],
      remote: [t("远程工作区"), shares.length ? t("{n} 个能打开", { n: shares.length }) : ""]
    };
    [title, sub] = titles[nav.page.startsWith("history:") ? "history" : nav.page] ?? ["", ""];
  }

  return (
    <header className="toolbar">
      <div className="nav-btns">
        <button type="button" className="tb-btn" aria-label={t("后退")} disabled={!nav.canBack} onClick={nav.back}><Ic name="back" /></button>
        <button type="button" className="tb-btn" aria-label={t("前进")} disabled={!nav.canForward} onClick={nav.forward}><Ic name="fwd" /></button>
      </div>
      <div className="tb-title"><strong>{title}</strong><span>{sub}</span></div>
      <div className="tb-right">
        <button type="button" className="search" aria-haspopup="dialog" onClick={() => nav.setPaletteOpen(true)}>
          <Ic name="search" size="sm" /><span>{t("搜索或跳转")}</span><kbd>{keyLabel("K")}</kbd>
        </button>
        <button type="button" className="btn btn--primary" id="sendBtn" onClick={onSend}><Ic name="send" />{t("发送")}</button>
      </div>
    </header>
  );
}

/** 发送按钮：在某台在线设备的页面上就直接选文件发给它；别处打开命令面板挑设备。 */
export function useSendAction(openPaletteForSend: () => void) {
  const ctx = useAppContext();
  const nav = useNav();
  return () => {
    if (nav.page.startsWith("dev:")) {
      const device = buildDevices(ctx.trustedDevices, ctx.nearbyDevices).find((d) => `dev:${d.id}` === nav.page)?.nearby;
      if (device) { void pickAndSend(ctx, device); return; }
      nav.toast(ctx.t("这台设备不在线，等它上线再发"), { icon: "info" });
      return;
    }
    if (ctx.trustedDevices.length === 0) {
      nav.toast(ctx.t("先配对一台设备，才能发送"), { icon: "info" });
      return;
    }
    openPaletteForSend();
  };
}
