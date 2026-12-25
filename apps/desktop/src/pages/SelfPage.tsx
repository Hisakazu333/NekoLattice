/* 这台电脑：别的设备看到的样子，以及这台电脑现在对外开放了什么。
   hero 是名字（可以就地改）、系统和设备指纹；三张卡是收件、共享文件夹、AI 与应用，开关都接宿主真实命令；
   下面是最近收到的文件，点「打开」直接在访达 / 资源管理器里定位。
   可信设备在侧栏里，这里不重复；算力与工具还没做，入口只在侧栏。 */
import { activeGrants } from "./access/grants";
import { useState } from "react";
import { useAppContext } from "../context/AppContext";
import type { AppContextType } from "../context/appContextTypes";
import { copyTextToClipboard, errorMessage } from "../context/helpers";
import { toggleReceive } from "../shell/actions";
import { availableFolder, refreshHostShare, runHostShare, useHostShare } from "../shell/hostShare";
import { fmt, groupFingerprint, osLabel, selfArt, trustedName, when } from "../shell/model";
import { useNav, type PaneId } from "../shell/nav";
import type { TransferDto } from "../types";
import { SecurityLabel } from "./tasks/transferMenu";
import { Art, Ic, Pix, Thumb } from "../ui/icons";
import { Switch, cx, useJust } from "../ui/lattice";
import { isOk } from "./device/deviceData";

const RECENT = 5;

function TileIc({ icon, live = false }: { icon: string; live?: boolean }) {
  return <span className={cx("tile ctile", live && "is-live")}><Pix name={icon} /></span>;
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

/** 开关刚拨过的那一下给卡片加 lit，让图标和状态字重新亮一遍 */
function useLit(on: boolean): string {
  return useJust(on) ? " lit" : "";
}

export function SelfPage() {
  const ctx = useAppContext();
  return (
    <div className="page narrow narrow--wide">
      <SelfHero />
      <div className="tiles">
        <ReceiveTile />
        <ShareTile />
        <BridgeTile />
      </div>
      <RecentGroup ctx={ctx} />
    </div>
  );
}

function SelfHero() {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const [editing, setEditing] = useState(false);
  const identity = ctx.snapshot?.device_identity;
  const saved = ctx.snapshot?.device_name || identity?.device_name || "";

  const finish = (save: boolean) => {
    const next = ctx.deviceNameInput.trim();
    if (save && next && next !== saved) void ctx.saveDeviceName();
    else ctx.setDeviceNameInput(saved);
    setEditing(false);
  };
  const copyFingerprint = () => {
    if (!identity) return;
    copyTextToClipboard(identity.public_key_fingerprint)
      .then(() => nav.toast(t("已复制这台电脑的设备指纹")))
      .catch((error) => ctx.setError(errorMessage(error)));
  };

  return (
    <div className="hero">
      <div className="hero-art"><Art id={selfArt(identity?.platform)} className="" /></div>
      <div>
        {editing ? (
          <input
            className="input input--text hero-name-input"
            aria-label={t("这台电脑的名字")}
            maxLength={32}
            autoFocus
            value={ctx.deviceNameInput}
            onChange={(event) => ctx.setDeviceNameInput(event.currentTarget.value)}
            onBlur={() => finish(true)}
            onKeyDown={(event) => {
              if (event.key === "Enter") finish(true);
              if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); finish(false); }
            }}
          />
        ) : (
          <h1 className="hero-name">
            {saved || t("这台电脑")}
            <button type="button" className="btn btn--icon btn--plain" aria-label={t("改名字")} disabled={!ctx.snapshot} onClick={() => setEditing(true)}>
              <Ic name="pen" size="sm" />
            </button>
          </h1>
        )}
        <div className="hero-line">
          {identity ? osLabel(identity.platform) : ""}
        </div>
        {identity?.public_key_fingerprint && (
          <button type="button" className="fp fp-btn" title={t("复制")} onClick={copyFingerprint}>
            {t("设备指纹")} <span className="mono">{groupFingerprint(identity.public_key_fingerprint)}</span>
          </button>
        )}
      </div>
    </div>
  );
}

function ReceiveTile() {
  const ctx = useAppContext();
  const { t } = ctx;
  const on = ctx.receiveSession !== null;
  const busy = ctx.busy === "receive" || ctx.busy === "stop-receive";
  const lit = useLit(on);
  const dir = ctx.receiveDir || ctx.snapshot?.receive_dir || "";
  const policy = ctx.receivePolicy === "block_all" ? t("拒收所有来件")
    : ctx.receivePolicy === "auto_accept_trusted" ? t("可信设备发来的直接收下") : t("可信设备发来的先问你");
  return (
    <article className={cx("stile", !on && "is-off") + lit}>
      <header className="stile-h">
        <TileIc icon="down" />
        <h2>{t("收件")}</h2>
        <Switch on={on} label={t("收件")} disabled={busy} onChange={() => void toggleReceive(ctx)} />
      </header>
      <div className="stile-big">{t(on ? "正在收件" : "收件已关")}</div>
      <div className="stile-sub">{on ? policy : t("别的设备现在发不过来")}</div>
      <footer className="stile-foot">
        <button type="button" className="btn" disabled={!dir} onClick={() => void ctx.openPath(dir)}>{t("打开保存位置")}</button>
        <More pane="transfer" />
      </footer>
    </article>
  );
}

function ShareTile() {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const { host, busy, shared: label, failed, unavailable } = useHostShare();
  const on = host?.enabled ?? false;
  const granted = host?.grants.length ?? 0;
  const lit = useLit(!!label && granted > 0);

  const run = async (command: Parameters<typeof runHostShare>[0], args: Record<string, unknown> | undefined, done: string | null) => {
    try {
      const next = await runHostShare(command, args);
      if (!next) return;
      if (next.enabled && (next.error || !next.listening)) {
        nav.toast(t(next.error || "共享没有启动"), { tone: "error", icon: "alert" });
      } else if (done) {
        nav.toast(t(next.enabled && !availableFolder(next) ? "还没选文件夹" : done));
      }
    } catch (error) {
      ctx.setError(errorMessage(error));
      void refreshHostShare();
    }
  };

  return (
    <article className={cx("stile", !on && "is-off") + lit}>
      <header className="stile-h">
        <TileIc icon="folderOpen" />
        <h2>{t("共享文件夹")}</h2>
        <Switch
          on={on}
          label={t("共享文件夹")}
          disabled={!host || busy}
          onChange={(next) => void run("set_remote_access_enabled", { enabled: next }, next ? "共享文件夹已开启" : "共享文件夹已关闭")}
        />
      </header>
      <div className="stile-big">{failed ? t("无法读取共享状态") : unavailable ? t("共享没有启动")
        : on ? (label ? t("「{name}」", { name: label }) : t("还没选文件夹")) : t("没有共享")}</div>
      <div className="stile-sub">
        {failed ? null : unavailable ? t(host?.error || "共享没有启动") : on
          ? (label ? t("已授权 {n} 台设备", { n: granted }) : t("未选择：远程设备无法访问任何文件"))
          : t("可信设备看不到这台电脑上的任何文件")}
      </div>
      <footer className="stile-foot">
        {failed && <button type="button" className="btn" onClick={() => void refreshHostShare()}>{t("重试")}</button>}
        {on && label && <button className="btn" onClick={() => nav.openPrefs("workspace")}>{t("设备权限")}</button>}
        {on && !label && (
          <button type="button" disabled={busy} className="btn btn--primary" onClick={() => void run("select_remote_access_shared_root", { title: t("选择要共享给可信设备的文件夹") }, null)}>
            {t("选择文件夹…")}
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
  const granted = activeGrants(ctx.localBridgeAuthorizations).length;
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
        <TileIc icon="bot" live={active && attn} />
        <h2>{t("AI 与应用")}</h2>
      </header>
      <div className={cx("stile-big", active && attn && "is-attn")}>{big}</div>
      <div className="stile-sub">{active ? t("只接受这台电脑上的应用") : status?.last_error ? t(status.last_error) : null}</div>
      <footer className="stile-foot">
        <button type="button" className={cx("btn", attn && "btn--accent")} onClick={() => nav.go(attn ? "activity" : "access")}>
          {t(attn ? "去决定" : "管理")}
        </button>
      </footer>
    </article>
  );
}

function peerOf(ctx: AppContextType, transfer: TransferDto): string {
  const trusted = ctx.trustedDevices.find((item) => item.device_id === transfer.peer_device_id);
  if (trusted) return trustedName(trusted);
  return transfer.peer_name || transfer.target_host || ctx.t("收件码");
}

/** 最近收到的几批文件：收完最常做的事就是找到它们 */
function RecentGroup({ ctx }: { ctx: AppContextType }) {
  const nav = useNav();
  const { t } = ctx;
  const recent = ctx.transfers
    .filter((item) => item.direction === "receive" && isOk(item.status))
    .sort((a, b) => b.created_at_ms - a.created_at_ms)
    .slice(0, RECENT);
  if (recent.length === 0) return null;
  return (
    <section className="group">
      <div className="group-h">
        <h2>{t("最近收到")}</h2>
        <button type="button" className="btn btn--plain" onClick={() => nav.go("history")}>{t("全部记录")}<Ic name="chev" size="sm" /></button>
      </div>
      <div className="list">
        {recent.map((item) => (
          <div className="list-row" key={item.id}>
            <Thumb name={item.root_name} size="sm" group={item.file_count > 1} />
            <div style={{ minWidth: 0 }}>
              <span className="t">{item.root_name || t("未命名传输")}</span>
              <span className="m">
                <span className="log-meta">{t("来自 {name}", { name: peerOf(ctx, item) })} · {item.file_count > 1 ? `${fmt(item.total_bytes)} · ${t("{n} 项", { n: item.file_count })}` : fmt(item.total_bytes)}</span>
                <SecurityLabel transfer={item} />
              </span>
            </div>
            <div className="list-end">
              <span className="when">{when(item.created_at_ms, t)}</span>
              <button type="button" className="btn btn--plain" disabled={ctx.busy === "open"} onClick={() => void ctx.openTransferLocation(item)}>{t("打开")}</button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
