/* 一台可信设备的页面。上面是 hero（插画、名字、在线状态、指纹、更多），
   收发与连接路线放在上面，往来记录和双方的共享权限在下面独立排布。
   解除配对从「更多」进，在 hero 下面就地确认。数据全部来自 AppContext 和宿主命令。 */
import { useState } from "react";
import { useAppContext } from "../context/AppContext";
import { useDeviceViews, type DeviceView } from "../shell/model";
import { useNav } from "../shell/nav";
import { GrantTime } from "../ui/GrantTime";
import { grantFor, levelLabel } from "../shell/workspaceAccess";
import { useHostShare } from "../shell/hostShare";
import { useDeviceShare } from "../shell/remoteShares";
import { Ic } from "../ui/icons";
import { cx, Empty, useJust } from "../ui/lattice";
import { DeviceHero } from "./device/DeviceHero";
import { IncomingCard } from "./device/IncomingCard";
import { OpenToYouCard } from "./device/OpenToYouCard";
import { RouteCard } from "./device/RouteCard";
import { HistoryCard } from "./device/HistoryCard";
import { QueueCard, SendColumn } from "./device/SendColumn";
import { peerTransfers, receivingFrom, tildePath } from "./device/deviceData";
import { usePasteText } from "./device/hooks";

export function DevicePage({ id }: { id: string }) {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const device = useDeviceViews(ctx).find((item) => item.id === id) ?? null;
  usePasteText(device);

  if (!device) {
    return (
      <div className="page">
        <Empty
          icon="device"
          title={t("这台设备已经不在可信列表里")}
          sub={t("可能已经解除配对。重新配对后会回到侧栏。")}
          action={<button type="button" className="btn" onClick={() => nav.go("pair")}>{t("配对新设备")}</button>}
        />
      </div>
    );
  }
  return <DeviceBody key={device.id} device={device} />;
}

function DeviceBody({ device }: { device: DeviceView }) {
  const ctx = useAppContext();
  const share = useDeviceShare(device.id, device.online);
  const [unpairAsk, setUnpairAsk] = useState(false);
  const history = peerTransfers(ctx.transfers, device.id);
  const wideRules = !device.online || (history.length > 0 && history.length <= 2);
  const receiving = receivingFrom(ctx, device.id);

  return (
    <div className="page device-page">
      <DeviceHero device={device} history={history} onAskUnpair={() => setUnpairAsk(true)} />
      {unpairAsk && <UnpairConfirm device={device} onCancel={() => setUnpairAsk(false)} />}
      <div className="grid2">
        <div className="col device-send"><SendColumn device={device} /></div>
        <IncomingCard device={device} receiving={receiving} />
        <RouteCard device={device} />
      </div>
      <QueueCard device={device} />
      <div className={cx("device-details", wideRules && "wide-rules")}>
        {history.length > 0 && <HistoryCard device={device} history={history} />}
        {device.online && <OpenToYouCard device={device} share={share} />}
        <RulesCard device={device} />
      </div>
    </div>
  );
}

/** 解除配对的就地确认：说清楚解除之后会怎样，取消或 Esc 收起 */
function UnpairConfirm({ device, onCancel }: { device: DeviceView; onCancel: () => void }) {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const { host } = useHostShare();
  const shared = grantFor(host, device.id, device.fingerprint)?.folder;

  const unpair = async () => {
    if (!device.trusted) return;
    if (!(await ctx.forgetTrustedDevice(device.trusted))) return;
    nav.toast(t("已解除和 {name} 的配对", { name: device.name }));
    nav.go("self");
  };

  return (
    <div
      className="card unpair"
      role="alertdialog"
      aria-label={t("解除和 {name} 的配对？", { name: device.name })}
      onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); onCancel(); } }}
    >
      <Ic name="alert" />
      <div>
        <strong>{t("解除和 {name} 的配对？", { name: device.name })}</strong>
        <span>
          {shared
            ? t("将取消对「{name}」的访问，来件不再按可信设备处理。", { name: shared })
            : t("来件不再按可信设备处理，重新配对后才能恢复信任。")}
        </span>
      </div>
      <div className="confirm-actions">
        <button type="button" className="btn" autoFocus onClick={onCancel}>{t("取消")}</button>
        <button type="button" className="btn btn--danger-solid" disabled={ctx.busy === "forget"} onClick={() => void unpair()}>
          {t("解除配对")}
        </button>
      </div>
    </div>
  );
}

const POLICY_TEXT = {
  always_ask: "每次先问你",
  auto_accept_trusted: "直接收下",
  block_all: "现在拒收所有来件"
} as const;

/** 这台电脑对它的规则：收件规则通用，远程权限单独按设备和指纹读取 */
function RulesCard({ device }: { device: DeviceView }) {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const { host, shared, failed, unavailable } = useHostShare();
  const grant = grantFor(host, device.id, device.fingerprint);
  const dir = tildePath(ctx.receiveDir || ctx.snapshot?.receive_dir || "");
  const receiveOff = ctx.receiveSession === null;
  const policy = receiveOff ? t("收件关着，现在发不过来") : t(POLICY_TEXT[ctx.receivePolicy]);
  const j = useJust(`${ctx.receivePolicy}|${receiveOff}|${host?.enabled}|${host?.shared_root_label}`);

  return (
    <div className={`card rules${j}`}>
      <div className="card-h"><h2>{t("这台电脑对 {name}", { name: device.name })}</h2></div>
      <div className="rule">
        <Ic name="down" size="sm" />
        <div>
          <strong>{t("它发来的文件")}</strong>
          <span>{policy}{!receiveOff && ctx.receivePolicy !== "block_all" && <> · <span className="num">{dir}</span></>}</span>
        </div>
        <button type="button" className="btn btn--plain" onClick={() => nav.openPrefs("transfer")}>{t("更改")}</button>
      </div>
      <div className="rule">
        <Ic name="folderOpen" size="sm" />
        <div>
          <strong>{t("你的共享文件夹")}</strong>
          <span>
            {failed ? t("无法读取共享状态") : unavailable ? t("共享没有启动") : shared
              ? grant ? <>{t(levelLabel[grant.level])} · <bdi>{grant.folder}</bdi> · <GrantTime lifetime={grant.lifetime} end={grant.expires_at_ms} /></> : t("未授权")
              : t("没有共享文件夹")}
          </span>
        </div>
        <button type="button" className="btn btn--plain" onClick={() => nav.openPrefs("workspace")}>{t(shared ? "更改" : "设置")}</button>
      </div>

    </div>
  );
}
