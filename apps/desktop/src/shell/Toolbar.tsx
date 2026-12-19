/* 工具栏：照原型 renderToolbar()。后退、页面标题和副标题、⌘K 搜索、发送。 */
import { useAppContext } from "../context/AppContext";
import { CURRENT_VERSION } from "../updateCheck";
import { Ic } from "../ui/icons";
import { useNav } from "./nav";
import { buildDevices, osLabel, pendingCount, runningCount, unpairedNearby } from "./model";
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
    sub = `NekoLattice ${CURRENT_VERSION}`;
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
    sub = t("{name} 的共享文件夹", { name: devices.find((d) => d.id === id)?.name ?? "" });
  } else {
    const titles: Record<string, [string, string]> = {
      welcome: [t("开始使用"), t("三步就能开始互发")],
      self: [t("这台电脑"), ctx.snapshot ? osLabel(ctx.snapshot.device_identity.platform) : ""],
      activity: [t("等你决定"), pending ? t("{n} 项待处理", { n: pending }) : t("没有待处理")],
      running: [t("正在运行"), running ? t("{n} 项", { n: running }) : t("没有任务")],
      history: [t("记录"), t("文件往来和 AI 调用")],
      access: [t("AI 与应用"), ctx.localBridgeStatus?.active ? t("{n} 个应用已授权", { n: ctx.localBridgeAuthorizations.length }) : t("已关闭")],
      caps: [t("算力与工具"), t("规划中")],
      pair: [t("配对新设备"), t("核对 6 位数字")]
    };
    [title, sub] = titles[nav.page.startsWith("history:") ? "history" : nav.page] ?? ["", ""];
  }

  return (
    <header className="toolbar">
      <div className="nav-btns">
        <button type="button" className="tb-btn" aria-label={t("后退")} disabled={!nav.canBack} onClick={nav.back}><Ic name="back" /></button>
        <button type="button" className="tb-btn" aria-label={t("前进")} disabled><Ic name="fwd" /></button>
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
      const device = ctx.nearbyDevices.find((d) => `dev:${d.id}` === nav.page);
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
