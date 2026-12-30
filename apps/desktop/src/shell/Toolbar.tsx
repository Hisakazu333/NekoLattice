/* 工具栏：后退 / 前进、页面标题和一行状态、⌘K 搜索、发送。副标题只写当前状态，不写口号。
   整条工具栏是窗口拖动区，靠 data-tauri-drag-region="deep" 生效；按钮和输入框会拦住拖动。 */
import { useAppContext } from "../context/AppContext";
import { useWorkspaceCount } from "../context/workspaceTasks";
import { Ic } from "../ui/icons";
import { useNav } from "./nav";
import { osLabel, pendingCount, runningCount, unpairedNearby } from "./model";
import type { RemoteShare } from "./remoteShares";
import { setInboxOpen, useLocalPrefs } from "../prefs/localPrefs";
import { keyLabel } from "./Sidebar";

export function Toolbar({ shares, onSend }: { shares: RemoteShare[]; onSend: () => void }) {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const { inboxOpen } = useLocalPrefs();
  const pending = pendingCount(ctx);
  const copies = useWorkspaceCount();
  const running = runningCount(ctx) + copies;

  let title = "";
  let sub = "";
  if (nav.prefsOpen) {
    title = t("设置");
    sub = ctx.appVersion ? `NekoLattice ${ctx.appVersion}` : "NekoLattice";
  } else if (nav.page.startsWith("dev:")) {
    title = t("设备");
  } else if (nav.page.startsWith("near:")) {
    const device = unpairedNearby(ctx.trustedDevices, ctx.nearbyDevices).find((d) => `near:${d.id}` === nav.page);
    title = device?.name ?? t("配对新设备");
    sub = device ? `${osLabel(device.platform)} · ${t("在附近 · 未配对")}` : "";
  } else if (nav.page.startsWith("ws:")) {
    title = t("远程工作区");
  } else {
    const withQueue = copies > 0 || ctx.sendQueue.some(entry => !entry.inFlight);
    const activitySub = pending || !running ? "" : t(withQueue ? "{n} 项" : "{n} 项在传", { n: running });
    const bridge = ctx.localBridgeStatus;
    const titles: Record<string, [string, string]> = {
      welcome: [t("开始使用"), ""],
      tour: [t("开始使用"), ""],
      self: [t("这台电脑"), ""],
      activity: [t("进行中"), activitySub],
      history: [t("记录"), ""],
      access: [t("AI 与应用"), bridge?.active ? t("只接受这台电脑上的应用") : t("没有运行")],
      caps: [t("算力与工具"), t("规划中")],
      pair: [t("配对新设备"), ""],
      "pair-code": [t("配对新设备"), ""],
      remote: [t("远程工作区"), shares.length ? t("{n} 个能打开", { n: shares.length }) : ""]
    };
    [title, sub] = titles[nav.page.startsWith("history:") ? "history" : nav.page] ?? ["", ""];
  }

  // A workspace upload targets a particular grant. Don't offer a second,
  // unrelated send action next to it or to the device drop zone.
  const showSend = !nav.prefsOpen && (nav.page === "self" || nav.page === "history" || nav.page.startsWith("history:") || nav.page === "activity" && running > 0);
  return (
    <header className="toolbar" data-tauri-drag-region="deep">
      <div className="nav-btns">
        <button type="button" className="tb-btn" aria-label={t("后退")} disabled={!nav.canBack} onClick={nav.back}><Ic name="back" /></button>
        <button type="button" className="tb-btn" aria-label={t("前进")} disabled={!nav.canForward} onClick={nav.forward}><Ic name="fwd" /></button>
      </div>
      <div className="tb-title"><strong>{title}</strong><span>{sub}</span></div>
      <div className="tb-right">
        <button type="button" className="search" aria-haspopup="dialog" onClick={() => nav.setPaletteOpen(true)}>
          <Ic name="search" size="sm" /><span>{t("搜索或跳转")}</span><kbd>{keyLabel("K")}</kbd>
        </button>
        {!nav.prefsOpen && (
          <button type="button" className="tb-btn" id="inbox-toggle" aria-expanded={inboxOpen}
            aria-label={t("收件栏")} aria-controls={inboxOpen ? "inbox-panel" : undefined}
            title={t("收件栏") + " " + keyLabel("\\")} onClick={() => setInboxOpen(!inboxOpen)}>
            <Ic name="inbox" />
          </button>
        )}
        {(showSend || ctx.composer.draft) && !nav.prefsOpen && (
          <button type="button" className="btn btn--primary" id="sendBtn" onClick={onSend} title={keyLabel("N")}>
            <Ic name={ctx.composer.draft ? "pen" : "send"} />{t(ctx.composer.draft ? "草稿" : "发送")}
          </button>
        )}
      </div>
    </header>
  );
}
