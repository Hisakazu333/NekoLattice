/* 连线台下面的那一句话和一个按钮，引导页和配对页共用。文字按真实状态变，没有假进度。 */
import type { ReactNode } from "react";
import { useAppContext } from "../../context/AppContext";
import { copyTextToClipboard, errorMessage } from "../../context/helpers";
import { buildDiscoveryCopy } from "../../networkPermissionHints";
import { pickForDraft, toggleReceive } from "../../shell/actions";
import { artFor, type DeviceView } from "../../shell/model";
import { useNav } from "../../shell/nav";
import type { DeviceDto, TransferStatusDto } from "../../types";
import { Art, Ic } from "../../ui/icons";
import { RELEASES_PAGE } from "../../updateCheck";

export function Panel({ title, children }: { title: string; children?: ReactNode }) {
  return <><h1>{title}</h1>{children && <div className="gd-actions">{children}</div>}</>;
}

export function ReceivePanel() {
  const ctx = useAppContext();
  const { t } = ctx;
  const hidden = ctx.receiveSession !== null;
  return (
    <Panel title={t(hidden ? "让附近的设备看到你" : "先打开收件")}>
      <button
        type="button"
        className="btn btn--primary lg"
        disabled={ctx.busy === "receive"}
        onClick={() => void (hidden ? ctx.updateDiscoveryEnabled(true) : toggleReceive(ctx))}
      >
        {t("现在打开")}
      </button>
    </Panel>
  );
}

/** onCode：已经在配对页上时，直接换到收件码那边，并按系统给一句排查提示；引导页不传，点了去配对页 */
export function FindPanel({ onCode }: { onCode?: () => void }) {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const discovery = buildDiscoveryCopy(ctx.discoveryStatus, 0, ctx.snapshot?.device_identity.platform);
  const broken = discovery.isError;
  const copyLink = () => {
    copyTextToClipboard(RELEASES_PAGE)
      .then(() => nav.toast(t("已复制下载链接")))
      .catch((error) => ctx.setError(errorMessage(error)));
  };
  return (
    <>
      <Panel title={t(broken ? "找不了附近的设备" : "在另一台设备上打开 NekoLattice")}>
        {!broken && <button type="button" className="btn btn--primary lg" onClick={copyLink}><Ic name="copy" size="sm" />{t("复制下载链接")}</button>}
        <button type="button" className={broken ? "btn btn--primary lg" : "btn lg"} onClick={onCode ?? (() => nav.go("pair"))}>
          {t(onCode ? "用收件码连" : broken ? "看看怎么办" : "找不到？")}
        </button>
      </Panel>
      {onCode && discovery.emptyBody && <p className="gd-foot">{t(discovery.emptyBody)}</p>}
    </>
  );
}

/** 附近有设备：选一台配对；发出请求后等对方核对；对方先发来请求时在这里直接决定 */
export function PairPanel({ devices, target, asking, onPick, onAsk }: {
  devices: DeviceDto[];
  target: DeviceDto | null;
  asking: boolean;
  onPick: (id: string | null) => void;
  onAsk: (device: DeviceDto) => void;
}) {
  const ctx = useAppContext();
  const { t } = ctx;
  const request = ctx.pendingPairingRequest;
  if (request && !asking) {
    const busy = ctx.busy === "pair";
    return (
      <Panel title={t("{name} 上的码一样吗？", { name: request.device_name })}>
        <button type="button" className="btn btn--primary lg" disabled={busy} onClick={() => void ctx.respondPairingRequest(true)}>{t("一样，接受")}</button>
        <button type="button" className="btn lg" disabled={busy} onClick={() => void ctx.respondPairingRequest(false)}>{t("不一样，拒绝")}</button>
      </Panel>
    );
  }
  if (!target) return (
    <Panel title={t("这台设备不在线，等它上线再发")}>
      <button type="button" className="btn lg" onClick={() => onPick(null)}>{t("再配一台")}</button>
    </Panel>
  );
  if (asking) return <Panel title={t("码一样，就在 {name} 上点接受", { name: target.name })} />;
  return (
    <>
      <h1>{t("找到了 {name}", { name: target.name })}</h1>
      {devices.length > 1 && (
        <div className="gd-picks" role="group" aria-label={t("附近的设备")}>
          {devices.map((device) => (
            <button type="button" key={device.id} aria-pressed={device.id === target.id} onClick={() => onPick(device.id)}>
              <Art id={artFor(device.platform)} /><span>{device.name}</span>
            </button>
          ))}
        </div>
      )}
      <div className="gd-actions">
        <button type="button" className="btn btn--primary lg" disabled={ctx.busy === "pair" || !target.public_key || !target.public_key_fingerprint || !target.pairing_code} onClick={() => onAsk(target)}>{t("配对")}</button>
      </div>
    </>
  );
}

const FAILED = new Set(["failed", "declined", "expired"]);

export function SendPanel({ peer, sending }: { peer: DeviceView; sending: TransferStatusDto | null }) {
  const ctx = useAppContext();
  const { t } = ctx;
  const target = peer.nearby;
  if (sending) {
    const waiting = sending.phase === "awaiting_approval";
    return (
      <Panel title={waiting ? t("等 {name} 点接收", { name: peer.name }) : sending.root_name?.trim() || t("文件")}>
        <button type="button" className="btn lg" disabled={ctx.busy === "cancel-transfer"} onClick={() => void ctx.cancelCurrentTransfer("send")}>{t("取消")}</button>
      </Panel>
    );
  }
  const last = ctx.sendTransferStatus;
  const failed = last !== null && FAILED.has(last.phase) && ctx.sendTargetId === peer.id;
  return (
    <Panel title={!target ? t("{name} 离线了", { name: peer.name }) : t(failed ? "没发出去，再试一次" : "拖个文件进来")}>
      <button type="button" className="btn btn--primary lg" disabled={!target} onClick={() => { if (target) void pickForDraft(ctx, target); }}>{t("选择文件…")}</button>
    </Panel>
  );
}

export function DonePanel({ peer }: { peer: DeviceView }) {
  const nav = useNav();
  const { t } = useAppContext();
  return (
    <Panel title={t("连好了")}>
      <button type="button" className="btn btn--primary lg" onClick={() => nav.go(`dev:${peer.id}`)}>{t("打开 {name}", { name: peer.name })}</button>
    </Panel>
  );
}
