/* 设置 · 设备与配对：照原型 PANE_BODY.devices。可信设备列表、解除配对（先确认）、本机指纹都是真实数据；
   配对核对码由两边的设备钥匙算出（trusted_devices.rs pairing_code_for_values），没有有效期。 */
import { useState } from "react";
import { useAppContext } from "../context/AppContext";
import { useNav } from "../shell/nav";
import { ago, groupFingerprint, useDeviceViews, type DeviceView } from "../shell/model";
import { Art, Ic } from "../ui/icons";
import { AlwaysTag, Group, PlannedTag, Row } from "../ui/lattice";
import { ConfirmRow, useCopy } from "./parts";

function TrustedRow({ device, confirming, onConfirm }: {
  device: DeviceView; confirming: boolean; onConfirm: (open: boolean) => void;
}) {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const status = device.online ? `${t("在线")} · ${t("局域网")}` : `${t("离线")} · ${t("{when}在线", { when: ago(device.lastSeenMs) })}`;

  const forget = async () => {
    if (!device.trusted) return;
    await ctx.forgetTrustedDevice(device.trusted);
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
    <div className="row">
      <div className="row-lead">
        <Art id={device.art} />
        <div className="row-main">
          <strong>{device.name}</strong>
          <span>{status} · {t("指纹")} <span className="mono">{groupFingerprint(device.fingerprint).slice(0, 9)}</span></span>
        </div>
      </div>
      <div className="confirm-actions">
        <button type="button" className="btn btn--plain" onClick={() => nav.go(`dev:${device.id}`)}>{t("查看")}</button>
        <button type="button" className="btn" onClick={() => onConfirm(true)}>{t("解除…")}</button>
      </div>
    </div>
  );
}

export function DevicesPane() {
  const ctx = useAppContext();
  const nav = useNav();
  const copy = useCopy();
  const { t } = ctx;
  const devices = useDeviceViews(ctx);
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
      <Group title={t("配对")}>
        <Row title={t("允许附近的设备向我发起配对")}><PlannedTag /></Row>
        <Row title={t("核对方式")} sub={t("两边显示同一组 6 位码才接受")}><AlwaysTag /></Row>
      </Group>
      <Group title={t("这台电脑的身份")}>
        <div className="row">
          <div className="row-main"><strong>{t("设备指纹")}</strong><span className="mono">{fingerprint ? groupFingerprint(fingerprint) : "—"}</span></div>
          <button type="button" className="btn" disabled={!fingerprint} onClick={() => copy(fingerprint, "已复制设备指纹")}><Ic name="copy" size="sm" />{t("复制")}</button>
        </div>
        <Row title={t("重置设备身份")} sub={t("所有设备都要重新配对")}><PlannedTag /></Row>
      </Group>
    </>
  );
}
