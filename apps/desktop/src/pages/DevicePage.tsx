/* 原型 devicePage()：一台可信设备的页面。上面是 hero（插画、名字、指纹、发送、本周往来），
   左栏「发给它」（投递区、正在传、排队、往来），右栏「它发来的」（来件、连接路线、它开放给你的），
   底下「你给它的」。数据全部来自 AppContext 和宿主命令，没有后端的项目标「规划中」。 */
import { useMemo, useRef, useState } from "react";
import { useAppContext } from "../context/AppContext";
import type { ReceivePolicyMode } from "../context/helpers";
import { fmt, when, ago, useDeviceViews, type DeviceView } from "../shell/model";
import { useNav } from "../shell/nav";
import { Empty, Seg } from "../ui/lattice";
import { DeviceHero } from "./device/DeviceHero";
import { IncomingCard } from "./device/IncomingCard";
import { OpenToYouCard } from "./device/OpenToYouCard";
import { RouteCard } from "./device/RouteCard";
import { SendColumn } from "./device/SendColumn";
import { isOk, peerTransfers, receivingFrom, sendTo, shortDir, weekStats } from "./device/deviceData";
import { useDeviceShare, usePasteText } from "./device/hooks";
import { useHostShare } from "../shell/hostShare";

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
          icon="devices"
          title={t("这台设备已经不在可信列表里")}
          sub={t("可能已经解除配对。重新配对后会回到侧栏。")}
          action={<button type="button" className="btn" onClick={() => nav.go("pair")}>{t("配对新设备")}</button>}
        />
      </div>
    );
  }
  return <DeviceBody device={device} />;
}

function DeviceBody({ device }: { device: DeviceView }) {
  const ctx = useAppContext();
  const { t } = ctx;
  const share = useDeviceShare(device.id, device.online);
  const [unpairAsk, setUnpairAsk] = useState(false);
  const grantsRef = useRef<HTMLDivElement>(null);

  const history = useMemo(() => peerTransfers(ctx.transfers, device.id), [ctx.transfers, device.id]);
  const week = weekStats(history);
  const lastOk = history.find((item) => isOk(item.status));
  const encrypted = lastOk?.security_mode === "authenticated_encrypted_session";

  // 在这一页上见过的来件名：用来认出正在收的那一项是不是它发来的
  const offered = useRef(new Set<string>());
  if (ctx.pendingReceiveOffer?.sender_device_id === device.id) offered.current.add(ctx.pendingReceiveOffer.root_name);
  const receiving = receivingFrom(ctx, device.id, offered.current);
  const sending = sendTo(ctx, device.id);
  const flowing = Boolean((sending && sending.phase !== "completed") || receiving);

  const stats: Array<[string, string]> = [
    [t("{n} 次", { n: week.count }), t("本周往来")],
    [week.bytes > 0 ? fmt(week.bytes) : "—", t("本周收发")],
    device.online || week.lastMs
      ? [week.lastMs ? when(week.lastMs) : "—", t("上次往来")]
      : [device.lastSeenMs ? ago(device.lastSeenMs) : "—", t("上次在线")]
  ];

  const askUnpair = () => {
    setUnpairAsk(true);
    grantsRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  };

  return (
    <div className="page">
      <DeviceHero device={device} share={share} stats={stats} encrypted={encrypted} onAskUnpair={askUnpair} />
      <div className="grid2">
        <div className="col"><SendColumn device={device} history={history} /></div>
        <div className="col">
          <IncomingCard device={device} receiving={receiving} />
          <RouteCard device={device} flowing={flowing} />
          <OpenToYouCard device={device} share={share} />
        </div>
      </div>
      <div ref={grantsRef}>
        <GrantsCard device={device} confirming={unpairAsk} onConfirming={setUnpairAsk} />
      </div>
    </div>
  );
}

const POLICY: ReadonlyArray<readonly [ReceivePolicyMode, string]> = [
  ["always_ask", "每次问我"],
  ["auto_accept_trusted", "直接收下"]
];

/** 「你给它的」。收件方式和共享文件夹目前对所有可信设备一视同仁，这里如实说明，改动会影响全部设备。 */
function GrantsCard({ device, confirming, onConfirming }: {
  device: DeviceView; confirming: boolean; onConfirming: (next: boolean) => void;
}) {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const host = useHostShare();
  const dir = shortDir(ctx.receiveDir || ctx.snapshot?.receive_dir || "");
  const blocked = ctx.receivePolicy === "block_all";
  const shareText = host?.enabled && host.shared_root_label
    ? t("所有可信设备都能打开「{name}」", { name: host.shared_root_label })
    : t("没有开放共享文件夹");

  const unpair = async () => {
    if (!device.trusted) return;
    await ctx.forgetTrustedDevice(device.trusted);
    nav.toast(t("已和 {name} 解除配对", { name: device.name }), { icon: "info" });
    nav.go("self");
  };

  return (
    <div className="card" style={{ marginTop: 16 }}>
      <div className="card-h"><h2>{t("你给它的")}</h2></div>
      <div className="grant-cols">
        <div className="grant">
          <strong>{t("它发来的东西")}</strong>
          <span>{blocked ? t("现在拒收所有来件") : t("存到 {dir} · 对所有可信设备生效", { dir })}</span>
          <Seg
            label={t("它发来的东西")}
            items={POLICY.map(([value, label]) => [value, t(label)] as const)}
            value={ctx.receivePolicy}
            disabled={ctx.busy === "receive-policy"}
            onChange={(next) => void ctx.updateReceivePolicy(next)}
          />
        </div>
        <div className="grant">
          <strong>{t("打开你的共享文件夹")}</strong>
          <span>{shareText}</span>
          <button type="button" className="btn" onClick={() => nav.openPrefs("workspace")}>{t("管理共享…")}</button>
        </div>
        <div className="grant">
          <strong>{t("解除配对")}</strong>
          <span>{confirming ? t("解除后它要重新配对才能互发") : ""}</span>
          {confirming ? (
            <div className="confirm-actions">
              <button type="button" className="btn" onClick={() => onConfirming(false)}>{t("取消")}</button>
              <button type="button" className="btn btn--danger-solid" disabled={ctx.busy === "forget"} onClick={() => void unpair()}>
                {t("解除配对")}
              </button>
            </div>
          ) : (
            <button type="button" className="btn btn--danger" onClick={() => onConfirming(true)}>{t("解除配对…")}</button>
          )}
        </div>
      </div>
    </div>
  );
}
