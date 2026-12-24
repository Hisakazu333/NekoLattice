/* 一台可信设备的页面。上面是 hero（插画、名字、在线状态、指纹、发送 / 打开共享 / 更多），
   左栏「发给它」（投递区、正在传、排队、往来），右栏是它发来的东西、它开放给你的、这台电脑对它的规则。
   解除配对从「更多」进，在 hero 下面就地确认。数据全部来自 AppContext 和宿主命令。 */
import { useRef, useState } from "react";
import { useAppContext } from "../context/AppContext";
import { useDeviceViews, type DeviceView } from "../shell/model";
import { useNav } from "../shell/nav";
import { useHostShare } from "../shell/hostShare";
import { useDeviceShare } from "../shell/remoteShares";
import { Ic } from "../ui/icons";
import { Empty, useJust } from "../ui/lattice";
import { DeviceHero } from "./device/DeviceHero";
import { IncomingCard } from "./device/IncomingCard";
import { OpenToYouCard } from "./device/OpenToYouCard";
import { SendColumn } from "./device/SendColumn";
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

  // 在这一页上见过的来件名：用来认出正在收的那一项是不是它发来的
  const offered = useRef(new Set<string>());
  if (ctx.pendingReceiveOffer?.sender_device_id === device.id) offered.current.add(ctx.pendingReceiveOffer.root_name);
  const receiving = receivingFrom(ctx, device.id, offered.current);

  return (
    <div className="page">
      <DeviceHero device={device} share={share} onAskUnpair={() => setUnpairAsk(true)} />
      {unpairAsk && <UnpairConfirm device={device} onCancel={() => setUnpairAsk(false)} />}
      <div className="grid2">
        <div className="col"><SendColumn device={device} history={history} /></div>
        <div className="col">
          <IncomingCard device={device} receiving={receiving} />
          <OpenToYouCard device={device} share={share} />
          <RulesCard device={device} />
        </div>
      </div>
    </div>
  );
}

/** 解除配对的就地确认：说清楚解除之后会怎样，取消或 Esc 收起 */
function UnpairConfirm({ device, onCancel }: { device: DeviceView; onCancel: () => void }) {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const host = useHostShare();
  const shared = Boolean(host?.enabled && host.shared_root_label);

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
            ? t("之后它发来的文件要重新配对才能收，也打不开你共享的「{name}」了。", { name: host?.shared_root_label ?? "" })
            : t("之后它发来的文件要重新配对才能收。")}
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

/** 这台电脑对它的规则：收件方式和共享文件夹对所有可信设备一样，这里只读，改在设置里 */
function RulesCard({ device }: { device: DeviceView }) {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const host = useHostShare();
  const dir = tildePath(ctx.receiveDir || ctx.snapshot?.receive_dir || "");
  const receiveOff = ctx.receiveSession === null;
  const policy = receiveOff ? t("收件关着，现在发不过来") : t(POLICY_TEXT[ctx.receivePolicy]);
  const j = useJust(`${ctx.receivePolicy}|${receiveOff}|${host?.enabled}|${host?.shared_root_label}`);
  const shared = host?.enabled ? host.shared_root_label ?? "" : "";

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
            {shared
              ? host?.terminal_enabled
                ? t("能打开「{name}」，也能在里面开终端", { name: shared })
                : t("能打开和修改「{name}」", { name: shared })
              : t("没有共享文件夹")}
          </span>
        </div>
        <button type="button" className="btn btn--plain" onClick={() => nav.openPrefs("workspace")}>{t(shared ? "更改" : "设置")}</button>
      </div>
      <p className="rules-foot">{t("这两项对所有配对的设备都一样。")}</p>
    </div>
  );
}
