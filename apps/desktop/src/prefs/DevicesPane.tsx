/* 设置 · 设备与配对：照原型 PANE_BODY.devices。可信设备列表、解除配对（先确认）、本机指纹都是真实数据。
   宿主还没有「只允许附近设备发起配对」和「重置设备身份」，不放进来。 */
import { useState } from "react";
import { useAppContext } from "../context/AppContext";
import { useNav } from "../shell/nav";
import { Fingerprint } from "../ui/Fingerprint";
import { pinRecipient } from "../context/sendDraft";
import { ago, artFor, unpairedNearby, useDeviceViews, type DeviceView } from "../shell/model";
import { Art, Ic } from "../ui/icons";
import { Group, Row } from "../ui/lattice";
import { ConfirmRow } from "./parts";

function TrustedRow({ device, confirming, onConfirm }: {
  device: DeviceView; confirming: boolean; onConfirm: (open: boolean) => void;
}) {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const status = device.online ? `${t("在线")} · ${t("局域网")}` : `${t("离线")} · ${t("{when}在线", { when: ago(device.lastSeenMs, t) })}`;

  const forget = async () => {
    if (!device.trusted) return;
    if (await ctx.forgetTrustedDevice(device.trusted)) nav.toast(t("已解除和 {name} 的配对", { name: device.name }));
    onConfirm(false);
  };

  if (confirming) {
    return (
      <ConfirmRow
        title={t("解除和 {name} 的配对？", { name: device.name })}
        sub={t("要再互发文件得重新配对；已经收到的文件不受影响")}
        yes={t("解除配对")}
        busy={ctx.busy === "forget"}
        onNo={() => onConfirm(false)}
        onYes={() => void forget()}
      />
    );
  }
  return (
    <div className="row device-pin-row">
      <div className="row-lead">
        <Art id={device.art} />
        <div className="row-main">
          <strong>{device.name}</strong>
          <span>{status}{device.online && device.host && <> · <bdi className="mono">{device.host}</bdi></>}</span>
          <Fingerprint value={device.fingerprint} compact />
        </div>
      </div>
      <div className="confirm-actions">
        {device.nearby && <button type="button" className="btn btn--plain" onClick={() => {
          const recipient = device.nearby && pinRecipient(device.nearby, ctx.trustedDevices);
          if (recipient) { nav.closePrefs(); ctx.composer.open({ recipient }); }
        }}>{t("发送")}</button>}
        <button type="button" className="btn btn--plain" onClick={() => nav.go(`dev:${device.id}`)}>{t("查看")}</button>
        <button type="button" className="btn" onClick={() => onConfirm(true)}>{t("解除…")}</button>
      </div>
    </div>
  );
}

export function DevicesPane() {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const devices = useDeviceViews(ctx);
  const nearby = unpairedNearby(ctx.trustedDevices, ctx.nearbyDevices);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const fingerprint = ctx.snapshot?.device_identity.public_key_fingerprint ?? "";

  const side = (
    <>
      <span className="count">{t("{n} 台", { n: devices.length })}</span>
      <button type="button" className="btn btn--plain" onClick={() => nav.go("pair")}><Ic name="plus" size="sm" />{t("配对新设备")}</button>
    </>
  );

  return (
    <>
      <Group title={t("可信设备")} side={side}>
        {devices.length
          ? devices.map((device) => (
            <TrustedRow key={device.id} device={device} confirming={confirmId === device.id} onConfirm={(open) => setConfirmId(open ? device.id : null)} />
          ))
          : <Row title={t("还没有可信设备")} sub={t("配对后对方会出现在这里")} />}
      </Group>
      {nearby.length > 0 && <Group title={t("在附近 · 未配对")}>
        {nearby.map(device => (
          <div className="row device-pin-row" key={device.id}>
            <div className="row-lead">
              <Art id={artFor(device.platform)} />
              <div className="row-main"><strong>{device.name}</strong><span className="mono">{device.host}</span></div>
            </div>
            <button type="button" className="btn" onClick={() => nav.go(`near:${device.id}`)}>{t("配对")}</button>
          </div>
        ))}
      </Group>}
      <Group title={t("这台电脑的身份")}>
        <div className="row">
          {fingerprint ? <Fingerprint value={fingerprint} /> : <span>{t("设备指纹")} · —</span>}
        </div>
      </Group>
    </>
  );
}
