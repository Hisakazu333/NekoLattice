/* 桌面主窗口：照 docs/prototypes/desktop-panel-a.html（方向 A）。
   左边侧栏负责位置导航，右边是工具栏 + 当前页面；设置是盖在主区上的一页，不另开窗口。 */
import { useEffect, useRef } from "react";
import { isTauriRuntime } from "./tauri";
import { useWorkspaceTaskMonitor } from "./context/workspaceTasks";
import { AppProvider, useAppContext } from "./context/AppContext";
import type { ComposerMode } from "./context/helpers";
import { ArtSprite } from "./ui/icons";
import { NavProvider, useNav, type PageId } from "./shell/nav";
import { useDeviceViews } from "./shell/model";
import { Sidebar } from "./shell/Sidebar";
import { Toolbar } from "./shell/Toolbar";
import { Palette } from "./shell/Palette";
import { Toasts } from "./shell/Toasts";
import { useRemoteShares, type RemoteShare } from "./shell/remoteShares";
import { WelcomePage } from "./pages/WelcomePage";
import { guideSettled, settleGuide } from "./context/firstRun";
import { SelfPage } from "./pages/SelfPage";
import { DevicePage } from "./pages/DevicePage";
import { PairPage } from "./pages/PairPage";
import { ActivityPage } from "./pages/ActivityPage";
import { HistoryPage } from "./pages/HistoryPage";
import { AccessPage } from "./pages/AccessPage";
import { CapsPage } from "./pages/CapsPage";
import { RemotePage } from "./pages/RemotePage";
import { WorkspacePage } from "./pages/WorkspacePage";
import { AccessNotice } from "./shell/AccessNotice";
import { Prefs } from "./prefs/Prefs";
import { pinRecipient } from "./context/sendDraft";
import { shortcutFor } from "./shell/shortcuts";
import { InboxPanel } from "./shell/InboxPanel";
import { setInboxOpen, useLocalPrefs, useApplyLocalPrefs } from "./prefs/localPrefs";
import { DropPicker } from "./shell/DropPicker";
import { useDropHover } from "./shell/dropHover";
import { useOpenAfterReceive } from "./shell/openAfterReceive";

/** AppContext 的刷新节奏按大类走：设置、AI 与应用、进行中要本机接入的明细，远程工作区单独，其余都要设备和记录 */
function modeFor(page: PageId, prefsOpen: boolean): ComposerMode {
  if (prefsOpen || page === "access" || page === "activity") return "settings";
  if (page.startsWith("ws:")) return "remote";
  if (page === "history" || page.startsWith("history:")) return "transfers";
  return "send";
}

function PageView({ page, shares }: { page: PageId; shares: RemoteShare[] }) {
  if (page.startsWith("dev:")) return <DevicePage key={page} id={page.slice(4)} />;
  if (page.startsWith("near:")) return <PairPage key={page} nearbyId={page.slice(5)} />;
  if (page.startsWith("ws:")) {
    const deviceId = page.slice(3);
    return <WorkspacePage key={page} deviceId={deviceId} rootLabel={shares.find((s) => s.deviceId === deviceId)?.rootLabel ?? ""} />;
  }
  if (page.startsWith("history:")) return <HistoryPage key={page} initial={page.slice(8) === "ai" ? "ai" : "file"} />;
  switch (page) {
    case "welcome": return <WelcomePage key="welcome" />;
    case "tour": return <WelcomePage key="tour" tour />;
    case "activity": return <ActivityPage />;
    case "history": return <HistoryPage key="history" />;
    case "access": return <AccessPage />;
    case "caps": return <CapsPage />;
    case "pair": return <PairPage key="pair" />;
    case "pair-code": return <PairPage key="pair-code" startWithCode />;
    case "remote": return <RemotePage />;
    default: return <SelfPage />;
  }
}

function Shell() {
  useWorkspaceTaskMonitor();
  const ctx = useAppContext();
  const nav = useNav();
  const devices = useDeviceViews(ctx);
  const { inboxOpen } = useLocalPrefs();
  const onlineTrusted = devices.filter(device => device.online).map(device => device.id);
  const shares = useRemoteShares(onlineTrusted, nav.page === "remote" || nav.page.startsWith("ws:"));
  const send = () => {
    const here = devices.find(device => nav.page === `dev:${device.id}`)?.nearby;
    ctx.composer.open(!ctx.composer.draft && here ? { recipient: pinRecipient(here, ctx.trustedDevices) } : undefined);
  };
  const { setMode } = ctx;
  useApplyLocalPrefs(ctx.setAppearance);
  useDropHover();
  useOpenAfterReceive(ctx);

  useEffect(() => {
    document.documentElement.dataset.runtime = isTauriRuntime() ? "tauri" : "web";
  }, []);

  // 设备名单第一次读到时：早就配对过的人（比如从旧版升级）不该看到引导，直接换到这台电脑
  const { directoryReady } = ctx;
  const hadDevices = ctx.trustedDevices.length > 0;
  const { page, replace } = nav;
  const checked = useRef(false);
  useEffect(() => {
    if (!directoryReady || checked.current) return;
    checked.current = true;
    if (!hadDevices) return;
    settleGuide();
    if (page === "welcome") replace("self");
  }, [directoryReady, hadDevices, page, replace]);

  useEffect(() => {
    setMode(modeFor(nav.page, nav.prefsOpen));
  }, [nav.page, nav.prefsOpen, setMode]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || document.querySelector("dialog[open], [role=alertdialog], [role=menu]")) return;
      if (event.target instanceof Element && event.target.closest(".xterm")) return;
      const key = shortcutFor(event);
      if (key === "k") { event.preventDefault(); nav.setPaletteOpen(!nav.paletteOpen); return; }
      if (nav.paletteOpen) return;
      if (event.key === "Escape") {
        if (nav.prefsOpen) nav.closePrefs();
        else if (inboxOpen) {
          if (document.activeElement?.closest("#inbox-panel")) document.getElementById("inbox-toggle")?.focus();
          setInboxOpen(false);
        }
        return;
      }
      if (!key) return;
      event.preventDefault();
      switch (key) {
        case "1": case "n": send(); break;
        case "2": nav.openPrefs("devices"); break;
        case "3": nav.go("history"); break;
        case "4": nav.go("remote"); break;
        case "5": nav.openPrefs("general"); break;
        case ",": nav.openPrefs(); break;
        case "[": nav.back(); break;
        case "]": nav.forward(); break;
        case "\\":
          if (nav.prefsOpen) nav.closePrefs();
          setInboxOpen(nav.prefsOpen || !inboxOpen);
          break;
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [nav, inboxOpen, send]);

  const flush = nav.page.startsWith("ws:");
  return (
    <>
    <ArtSprite />
    <div className="window" id="win">
      <Sidebar shares={shares} />
      <section className="main" inert={nav.paletteOpen}>
        <Toolbar shares={shares} onSend={send} />
        <AccessNotice />
        <div className={flush ? "content is-flush" : "content"} id="content" inert={nav.prefsOpen || nav.paletteOpen}>
          {/* 桌面端读到设备名单之前先空着引导，免得配对过的人一闪而过 */}
          {nav.page === "welcome" && isTauriRuntime() && !directoryReady ? null : <PageView page={nav.page} shares={shares} />}
        </div>
        {inboxOpen && !nav.prefsOpen && <InboxPanel />}
        {nav.prefsOpen && <Prefs />}
        <Toasts />
      </section>
      {nav.paletteOpen && <Palette shares={shares} />}
      {ctx.composer.visible && <DropPicker />}
    </div>
    </>
  );
}

export function App() {
  // 第一次打开停在引导；跳过或配对过以后，启动停在这台电脑。没有可信设备时侧栏最上面一直有「开始使用」
  return <AppProvider><NavProvider initialPage={guideSettled() ? "self" : "welcome"}><Shell /></NavProvider></AppProvider>;
}
