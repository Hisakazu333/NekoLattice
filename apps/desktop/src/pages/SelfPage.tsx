/* 原型 selfPage()：「这台电脑」。hero 写本机名字和指纹，三块磁贴是收件、共享文件夹、AI 与应用，
   下面是可信设备。开关都接宿主真实命令；AI 与应用的本地桥随应用常驻、没有开关，就只显示状态；
   算力与工具没有后端，标「规划中」。 */
import { useAppContext } from "../context/AppContext";
import { errorMessage } from "../context/helpers";
import { toggleReceive } from "../shell/actions";
import { runHostShare, useHostShare } from "../shell/hostShare";
import { ago, crossMode, groupFingerprint, osLabel, selfArt, useDeviceViews } from "../shell/model";
import { PANES, useNav, type PaneId } from "../shell/nav";
import { startOfWeek } from "./device/deviceData";
import { Art, Ic, Pix } from "../ui/icons";
import { PlannedTag, Switch, cx } from "../ui/lattice";

const TILE_C: Partial<Record<PaneId, string>> = { transfer: "blue", workspace: "blue", bridge: "violet", caps: "amber" };
const CROSS = { off: "跨网关闭", direct: "跨网直连", relay: "跨网经中继" } as const;

function TileIc({ pane, live = false }: { pane: PaneId; live?: boolean }) {
  const icon = PANES.find(([key]) => key === pane)?.[2] ?? "gear";
  return <span className={cx("tile ctile", `c-${TILE_C[pane]}`, live && "is-live")}><Pix name={icon} p={2} /></span>;
}

function More({ pane }: { pane: PaneId }) {
  const nav = useNav();
  const { t } = useAppContext();
  return (
    <button type="button" className="btn btn--plain stile-more" onClick={() => nav.openPrefs(pane)}>
      {t("设置")}<Ic name="chev" size="sm" />
    </button>
  );
}

export function SelfPage() {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const identity = ctx.snapshot?.device_identity;
  const name = ctx.snapshot?.device_name || identity?.device_name || "";
  const from = startOfWeek();
  const week = ctx.transfers.filter((item) => item.created_at_ms >= from);
  const received = week.filter((item) => item.direction === "receive").length;
  const sent = week.filter((item) => item.direction === "send").length;

  return (
    <div className="page narrow narrow--wide">
      <div className="hero">
        <div className="hero-art"><Art id={selfArt(identity?.platform)} className="" /></div>
        <div>
          <h1>{t("这台电脑")}</h1>
          <div className="hero-line">
            {[identity ? osLabel(identity.platform) : "", name ? t("显示为「{name}」", { name }) : ""].filter(Boolean).join(" · ")}
          </div>
          {identity?.public_key_fingerprint && (
            <div className="fp">{t("设备指纹")} <span className="mono">{groupFingerprint(identity.public_key_fingerprint)}</span></div>
          )}
        </div>
        <div className="stats">
          <div className="stat"><b>{t("{n} 次", { n: received })}</b><span>{t("本周收到")}</span></div>
          <div className="stat"><b>{t("{n} 次", { n: sent })}</b><span>{t("本周发出")}</span></div>
          <div className="stat"><b>{t("{n} 台", { n: ctx.trustedDevices.length })}</b><span>{t("可信设备")}</span></div>
        </div>
      </div>

      <div className="tiles">
        <ReceiveTile />
        <ShareTile />
        <BridgeTile />
        <article className="stile stile--plan">
          <TileIc pane="caps" />
          <div className="row-main"><strong>{t("开放算力与工具")}<PlannedTag /></strong><span>{t("还没有接入")}</span></div>
          <button type="button" className="btn" onClick={() => nav.go("caps")}>{t("查看")}</button>
        </article>
      </div>

      <TrustedGroup />
    </div>
  );
}

function ReceiveTile() {
  const ctx = useAppContext();
  const { t } = ctx;
  const on = ctx.receiveSession !== null;
  const port = ctx.snapshot?.receive_port ?? ctx.bindPort;
  const cross = crossMode(ctx.snapshot?.iroh_receive_mode);
  const busy = ctx.busy === "receive" || ctx.busy === "stop-receive";
  return (
    <article className={cx("stile", !on && "is-off")}>
      <header className="stile-h">
        <TileIc pane="transfer" />
        <h2>{t("收件")}</h2>
        <Switch on={on} label={t("收件")} disabled={busy} onChange={() => void toggleReceive(ctx)} />
      </header>
      <div className={cx("stile-big", on && "is-live")}>{t(on ? "正在收件" : "已关闭")}</div>
      <div className="stile-sub">{on ? <>{t("局域网")} <span className="num">:{port}</span> · {t(CROSS[cross])}</> : null}</div>
      <footer className="stile-foot">
        <button type="button" className="btn" disabled={!on || !ctx.receiveSession?.connection_code} onClick={() => void ctx.copyConnectionCode()}>
          <Ic name="copy" size="sm" />{t("复制收件码")}
        </button>
        <More pane="network" />
      </footer>
    </article>
  );
}

function ShareTile() {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const host = useHostShare();
  const on = host?.enabled ?? false;
  const label = host?.shared_root_label;

  const run = async (command: Parameters<typeof runHostShare>[0], args: Record<string, unknown> | undefined, done: string | null) => {
    try {
      await runHostShare(command, args);
      if (done) nav.toast(t(done));
    } catch (error) {
      ctx.setError(errorMessage(error));
    }
  };

  return (
    <article className={cx("stile", !on && "is-off")}>
      <header className="stile-h">
        <TileIc pane="workspace" />
        <h2>{t("共享文件夹")}</h2>
        <Switch
          on={on}
          label={t("共享文件夹")}
          disabled={!host}
          onChange={(next) => void run("set_remote_access_enabled", { enabled: next }, next ? "共享文件夹已开启" : "共享文件夹已关闭")}
        />
      </header>
      <div className="stile-big">{on ? (label ? `「${label}」` : t("还没选文件夹")) : t("没有共享")}</div>
      <div className="stile-sub">
        {on ? t("所有可信设备能打开 · 远程终端{state}", { state: t(host?.terminal_enabled ? "已开放" : "关闭") }) : null}
      </div>
      <footer className="stile-foot">
        {on && (
          <button type="button" className="btn" onClick={() => void run("select_remote_access_shared_root", undefined, null)}>
            {t(label ? "更换文件夹…" : "选择文件夹…")}
          </button>
        )}
        <More pane="workspace" />
      </footer>
    </article>
  );
}

function BridgeTile() {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const status = ctx.localBridgeStatus;
  const active = status?.active ?? false;
  const asking = status?.pending_authorization_client ?? null;
  const pendingActions = ctx.localBridgePendingActions.length;
  const granted = ctx.localBridgeAuthorizations.length;
  const attn = Boolean(asking) || pendingActions > 0;
  const big = !active
    ? t("没有运行")
    : asking ? t("{name} 申请授权", { name: asking })
      : pendingActions ? t("{n} 个操作等你决定", { n: pendingActions })
        : granted ? t("{n} 个应用已授权", { n: granted })
          : t("还没有应用接入");

  return (
    <article className={cx("stile", !active && "is-off")}>
      <header className="stile-h">
        <TileIc pane="bridge" live={active && attn} />
        <h2>{t("AI 与应用")}</h2>
        <span className="tag" style={{ marginLeft: "auto" }}>{t("仅本机")}</span>
      </header>
      <div className={cx("stile-big", active && attn && "is-attn")}>{big}</div>
      <div className="stile-sub">
        {active ? <>{t("仅本机")} <span className="num">:{status?.port}</span></> : status?.last_error ?? null}
      </div>
      <footer className="stile-foot">
        {active && (
          <button type="button" className={cx("btn", attn && "btn--accent")} onClick={() => nav.go(attn ? "activity" : "access")}>
            {t(attn ? "去决定" : "管理授权")}
          </button>
        )}
        <More pane="bridge" />
      </footer>
    </article>
  );
}

function TrustedGroup() {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const devices = useDeviceViews(ctx);
  const policy = ctx.receivePolicy === "auto_accept_trusted" ? t("来件直接收") : ctx.receivePolicy === "block_all" ? t("来件全部拒收") : t("来件先问我");

  return (
    <section className="group">
      <div className="group-h">
        <h2>{t("可信设备")}</h2>
        <span className="count">{t("{n} 台", { n: devices.length })}</span>
        <button type="button" className="btn btn--plain" onClick={() => nav.go("pair")}><Ic name="plus" size="sm" />{t("配对新设备")}</button>
      </div>
      <div className="list">
        {devices.map((device) => {
          const where = device.online
            ? `${t("局域网")} · ${device.host}`
            : device.lastSeenMs ? t("离线 · {ago}在线", { ago: ago(device.lastSeenMs) }) : t("离线");
          return (
            <button type="button" className="link-row" key={device.id} onClick={() => nav.go(`dev:${device.id}`)}>
              <Art id={device.art} />
              <span className="row-main"><strong>{device.name}</strong><span>{where} · {policy}</span></span>
              <span className="dot" style={{ color: device.online ? "var(--ok)" : "var(--text-3)" }} />
              <Ic name="chev" size="sm" className="chev" />
            </button>
          );
        })}
        {devices.length === 0 && (
          <div className="row">
            <div className="row-main"><strong>{t("还没有可信设备")}</strong></div>
            <button type="button" className="btn" onClick={() => nav.go("pair")}>{t("配对新设备")}</button>
          </div>
        )}
      </div>
    </section>
  );
}
