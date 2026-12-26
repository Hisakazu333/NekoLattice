import { useEffect, useRef } from "react";
import { useAppContext } from "../context/AppContext";
import { IncomingCard } from "../pages/device/IncomingCard";
import { isOk, senderView, tildePath } from "../pages/device/deviceData";
import { IncomingPairCard } from "../pages/pair/IncomingPairCard";
import { MyCode } from "../pages/pair/CodeLink";
import { ReceiveRunCard } from "../pages/tasks/RunCards";
import { ReceivedActions } from "../pages/tasks/ReceivedActions";
import { AutoCopyRow, OrganizeRow } from "../prefs/GeneralPanes";
import { CrossGroup, LimitGroup } from "../prefs/NetworkPane";
import { setInboxOpen } from "../prefs/localPrefs";
import { Ic } from "../ui/icons";
import { Group, Switch } from "../ui/lattice";
import { isActiveTransfer, pendingCount, useDeviceViews } from "./model";
import { toggleReceive } from "./actions";
import { useNav } from "./nav";

function Incoming() {
  const ctx = useAppContext();
  const { t, pendingReceiveOffer: offer, pendingPairingRequest: pair, receiveTransferStatus: status } = ctx;
  const devices = useDeviceViews(ctx);
  const nav = useNav();
  const moving = !offer && isActiveTransfer(status) && status.phase !== "awaiting_approval";
  const pending = pendingCount(ctx) - Number(!!offer) - Number(!!pair);
  const recent = ctx.transfers.find(item => item.direction === "receive" && isOk(item.status));

  return <>
    {offer && <IncomingCard key={offer.decision_id} device={senderView(devices, offer, t)} receiving={null} />}
    {pair && <IncomingPairCard key={pair.decision_id} request={pair} />}
    {moving && <ReceiveRunCard />}
    {pending > 0 && (
      <button type="button" className="btn" onClick={() => nav.go("activity")}>
        {t("{n} 项等你决定", { n: pending })}<Ic name="chev" size="sm" />
      </button>
    )}
    {!moving && !offer && recent && (
      <div className="inbox-recent">
        <div><span>{t("最近收到")}</span><bdi title={recent.root_name}>{recent.root_name || t("未命名传输")}</bdi></div>
        <ReceivedActions compact item={recent} />
      </div>
    )}
  </>;
}

/** Optional on wide screens. At minimum width it floats, so it never squeezes the editor or terminal. */
export function InboxPanel() {
  const ctx = useAppContext();
  const { t, receiveSession: session } = ctx;
  const nav = useNav();
  const dir = session?.receive_dir || ctx.receiveDir || ctx.snapshot?.receive_dir;
  const diag = ctx.receiveDiagnostics;
  const address = diag?.advertised_host && diag.port && diag.bind_addr === session?.bind_addr
    ? `${diag.advertised_host}:${diag.port}` : session?.bind_addr;
  const panel = useRef<HTMLElement>(null);

  useEffect(() => {
    if (document.activeElement?.id === "inbox-toggle") panel.current?.focus({ preventScroll: true });
    const clickAway = (event: PointerEvent) => {
      if (window.matchMedia("(min-width: 1260px)").matches || !(event.target instanceof Element)) return;
      if (event.target.closest("#content") && !event.target.closest("dialog")) setInboxOpen(false);
    };
    document.addEventListener("pointerdown", clickAway);
    return () => document.removeEventListener("pointerdown", clickAway);
  }, []);

  return (
    <aside className="inbox-panel" id="inbox-panel" tabIndex={-1} aria-label={t("收件栏")} ref={panel}>
      <header>
        <h2>{t("本机收件")}</h2>
        <Switch label={t("本机收件")} on={!!session} disabled={ctx.busy === "receive" || ctx.busy === "stop-receive"}
          onChange={() => void toggleReceive(ctx)} />
        <button type="button" className="tb-btn" aria-label={t("关闭收件栏")}
          onClick={() => { setInboxOpen(false); document.getElementById("inbox-toggle")?.focus(); }}>
          <Ic name="x" />
        </button>
      </header>
      <div className="inbox-body">
        <div className="inbox-live">
          <span className="mono">{address ? <>{t("监听地址")} <bdi>{address}</bdi></> : t("收件已关")}</span>
          {session && <MyCode showSettings={false} />}
          <button type="button" className="btn btn--plain inbox-dir" disabled={!dir} title={dir}
            aria-label={t("打开收件文件夹")} onClick={() => dir && void ctx.openPath(dir)}>
            <Ic name="folderOpen" /><bdi>{dir ? tildePath(dir) : t("打开收件文件夹")}</bdi>
          </button>
          <Incoming />
        </div>
        <CrossGroup />
        <Group title={t("收发文件")} side={<button type="button" className="btn btn--plain" onClick={() => nav.openPrefs("transfer")}>{t("设置")}<Ic name="chev" size="xs" /></button>}>
          <AutoCopyRow />
          <OrganizeRow />
        </Group>
        <LimitGroup />
        <button type="button" className="btn btn--plain" onClick={() => nav.openPrefs("storage")}>
          {t("收到的资料包")}<Ic name="chev" size="xs" />
        </button>
      </div>
    </aside>
  );
}
