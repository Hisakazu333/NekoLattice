/* 设备页左栏「发给它」：投递区、正在传（原型 xferCard）、排队等发，往来记录在 HistoryCard。
   拖到投递区的文件由 AppContext 的原生拖放按 data-device-drop-id 直接发给这台设备。 */
import { useState } from "react";
import { useAppContext } from "../../context/AppContext";
import { pickAndSend } from "../../shell/actions";
import { fmt, type DeviceView } from "../../shell/model";
import { useNav } from "../../shell/nav";
import { keyLabel } from "../../shell/Sidebar";
import { progressPercent } from "../../transferProgress";
import type { TransferDto, TransferStatusDto } from "../../types";
import { Ic, Thumb } from "../../ui/icons";
import { cx } from "../../ui/lattice";
import { etaText, sendTo } from "./deviceData";
import { HistoryCard } from "./HistoryCard";
import { BundleSendCard } from "./BundleSend";
import { TextSend } from "./TextSend";
import { CtxMenu } from "./CtxMenu";

export function SendColumn({ device, history }: { device: DeviceView; history: TransferDto[] }) {
  const [bundleOpen, setBundleOpen] = useState(false);
  const [textOpen, setTextOpen] = useState(false);
  return (
    <>
      <DropZone device={device} onBundle={() => setBundleOpen(true)} onText={() => setTextOpen(true)} />
      {textOpen && <TextSend device={device} close={() => setTextOpen(false)} />}
      {bundleOpen && device.nearby && <BundleSendCard target={device.nearby} name={device.name} onClose={() => setBundleOpen(false)} />}
      <XferCard device={device} />
      <QueueCard device={device} />
      {history.length > 0 && <HistoryCard device={device} history={history} />}
    </>
  );
}

const DropArt = () => (
  <div className="drop-art"><Thumb name="a.pdf" /><Thumb name="a.fig" /><Thumb name="a.zip" /></div>
);

function DropZone({ device, onBundle, onText }: { device: DeviceView; onBundle: () => void; onText: () => void }) {
  const ctx = useAppContext();
  const { t } = ctx;
  const target = device.nearby;
  const [menu, setMenu] = useState<{ x: number; y: number; anchor: HTMLElement } | null>(null);

  if (!target) {
    return (
      <div className="drop is-disabled">
        <DropArt />
        <div>
          <h3>{t("{name} 离线", { name: device.name })}</h3>
          <p>{t("它和这台电脑连上同一个网络、打开 NekoLattice 后，就能把文件拖到这里发给它。")}</p>
        </div>
      </div>
    );
  }

  const [before, after = ""] = t("或按 {key} 粘贴文字").split("{key}");
  return (
    <div className="drop" data-device-drop-id={device.id}>
      <DropArt />
      <div>
        <h3>{t("把文件拖到这里，发给 {name}", { name: device.name })}</h3>
        <p>{before}<kbd>{keyLabel("V")}</kbd>{after}</p>
      </div>
      <div className="confirm-actions">
        <button type="button" className="btn btn--primary" onClick={() => void pickAndSend(ctx, target)}>{t("选择文件…")}</button>
        <button
          type="button"
          className="btn btn--icon"
          aria-label={t("更多发送方式")}
          aria-haspopup="menu"
          aria-expanded={menu !== null}
          onClick={(event) => {
            if (menu) { setMenu(null); return; }
            const r = event.currentTarget.getBoundingClientRect();
            setMenu({ x: r.right - 220, y: r.bottom + 4, anchor: event.currentTarget });
          }}
        >
          <Ic name="more" />
        </button>
      </div>
      {menu && (
        <CtxMenu
          title={t("发给 {name}", { name: device.name })}
          x={menu.x}
          y={menu.y}
          anchor={menu.anchor}
          items={[
            { icon: "send", label: t("发送文字…"), run: onText },
            { icon: "folderOpen", label: t("选择文件夹…"), run: () => void pickAndSend(ctx, target, "folders") },
            { icon: "send", label: t("打包成资料包发送…"), run: onBundle }
          ]}
          onClose={(restoreFocus) => { const anchor = menu.anchor; setMenu(null); if (restoreFocus) anchor.focus(); }}
        />
      )}
    </div>
  );
}

function XferCard({ device }: { device: DeviceView }) {
  const ctx = useAppContext();
  const { t } = ctx;
  const status = sendTo(ctx, device.id);
  if (!status) return null;
  const done = status.phase === "completed";
  const name = status.root_name?.trim() || t("文件");
  const pct = done ? 100 : progressPercent(status);

  return (
    <div className="card" id="xferCard">
      <div className="card-h">
        <h2>{t(done ? "刚刚送达" : "正在传")}</h2>
        {!done && (
          <div className="confirm-actions">
          {ctx.canPauseSend && <button type="button" className="btn btn--plain" disabled={ctx.busy === "cancel-transfer"} onClick={() => void ctx.pauseCurrentTransfer()}>{t("暂停")}</button>}
          <button
            type="button"
            className="btn btn--plain"
            disabled={ctx.busy === "cancel-transfer"}
            onClick={() => void ctx.cancelCurrentTransfer("send")}
          >
            {t("取消")}
          </button>
          </div>
        )}
      </div>
      <div className="xfer">
        <Thumb name={name} />
        <div style={{ minWidth: 0 }}>
          <div className="xfer-name"><strong>{name}</strong><span>{t("发给 {name}", { name: device.name })}</span></div>
          <div className={cx("bar", done && "is-done")}><i style={{ width: `${pct}%` }} /></div>
          <div className="nums">
            {done ? (
              <>
                <span className="ok-text"><Ic name="checkCircle" size="xs" />{t("已送达 · SHA-256 已校验")}</span>
                <span>{fmt(status.total_bytes)}</span>
              </>
            ) : <SendNums status={status} pct={pct} />}
          </div>
        </div>
        <span />
      </div>
    </div>
  );
}

export function SendNums({ status, pct }: { status: TransferStatusDto; pct: number }) {
  const ctx = useAppContext();
  const { t } = ctx;
  if (status.phase === "connecting") return <span>{t("正在连接…")}</span>;
  if (status.phase === "awaiting_approval") return <span>{t("等对方接收")}</span>;
  if (status.phase === "retrying") return <span>{t("连接断了，正在重试…")}</span>;
  if (status.phase === "verifying") return <><span><b>{pct}%</b></span><span>{t("正在校验…")}</span></>;
  const metrics = ctx.transferStatus?.direction === "send" ? ctx.transferMetrics : null;
  const speed = metrics?.speedBytesPerSecond ?? null;
  const eta = metrics?.etaSeconds ?? null;
  return (
    <>
      <span><b>{pct}%</b></span>
      <span>{status.total_bytes > 0 ? `${fmt(status.bytes_transferred)} / ${fmt(status.total_bytes)}` : fmt(status.bytes_transferred)}</span>
      {speed ? <span>{fmt(speed)}/s</span> : null}
      {eta != null ? <span>{etaText(t, eta)}</span> : null}
    </>
  );
}

/** 发给它、还在排队的：暂停的可以继续，都可以移除 */
function QueueCard({ device }: { device: DeviceView }) {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const queued = ctx.sendQueue.filter((entry) => entry.kind === "device" && entry.target === device.id && !entry.inFlight);
  if (queued.length === 0) return null;

  return (
    <div className="card">
      <div className="card-h"><h2>{t("排队等发")}<span className="count">{queued.length}</span></h2></div>
      {queued.map((entry) => (
        <div className="list-row" key={entry.id}>
          <Thumb name={entry.label} size="sm" />
          <div style={{ minWidth: 0 }}>
            <span className="t">{entry.label}</span>
            <span className="m">{entry.paused ? t("已暂停") : t("等前一个传输结束")}</span>
          </div>
          <div className="confirm-actions">
            <button
              type="button"
              className="btn btn--plain"
              onClick={() => {
                ctx.cancelQueuedSend(entry.id);
                nav.toast(t("已从队列移除「{name}」", { name: entry.label }), { icon: "info" });
              }}
            >
              {t("移除")}
            </button>
            {entry.paused && (
              <button type="button" className="btn" onClick={() => ctx.resumeQueuedSendById(entry.id)}>{t("继续")}</button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
