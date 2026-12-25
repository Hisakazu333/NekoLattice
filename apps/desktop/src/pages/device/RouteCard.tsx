import { useAppContext } from "../../context/AppContext";
import { crossNote } from "../../prefs/parts";
import { crossMode, selfArt, type DeviceView } from "../../shell/model";
import { useNav } from "../../shell/nav";
import { Art, Ic } from "../../ui/icons";
import { cx } from "../../ui/lattice";
import { receivingFrom, sendTo } from "./deviceData";

const modes = { off: "关闭", direct: "直连", relay: "经中继" };

/** The line connects peers, not network hops. Discovery and local receive mode are separate facts. */
export function RouteCard({ device }: { device: DeviceView }) {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const tx = sendTo(ctx, device.id)?.phase === "transferring";
  const rx = receivingFrom(ctx, device.id)?.phase === "transferring";
  const mode = crossMode(ctx.snapshot?.iroh_receive_mode);
  const peer = device.nearby;
  const host = peer?.host.includes(":") ? `[${peer.host}]` : peer?.host;
  return (
    <section className="card route">
      <div className="card-h">
        <h2>{t("连接路线")}</h2>
        <span className="count">{tx || rx ? t("传输中") : t(device.online ? "在线" : "离线")}</span>
      </div>
      <div className="route-line">
        <div className="route-node"><Art id={selfArt(ctx.snapshot?.device_identity.platform)} /><b>{t("这台电脑")}</b></div>
        <div className={cx("route-seg", !device.online && !tx && !rx && "is-off")}>
          {tx && <i aria-label={t("发出")} role="img" />}
          {rx && <i aria-label={t("收到")} role="img" className="reverse" />}
          {!device.online && !tx && !rx && <Ic name="x" size="xs" />}
        </div>
        <div className="route-node"><Art id={device.art} /><b title={device.name}>{device.name}</b></div>
      </div>
      {peer && host && <div className="route-address">{t("局域网")} <bdi className="mono">{host}:{peer.port}</bdi></div>}
      {ctx.snapshot && (
        <div className="route-mode">
          <button className="btn btn--plain" type="button" onClick={() => nav.openPrefs("network")}>
            {t("跨网收件")} · {t(modes[mode])}<Ic name="chev" size="xs" />
          </button>
          {mode !== "off" && <p>{t(crossNote(mode))}</p>}
        </div>
      )}
    </section>
  );
}
