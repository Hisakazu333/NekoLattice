/* 原型 routeCard()：这台电脑到对方走哪条路。在线时走局域网直连（显示地址），离线时线断开；
   下面说明本机跨网收件现在的方式，经中继时保留元数据披露。正在传时线上有数据在走。 */
import { useAppContext } from "../../context/AppContext";
import { crossMode, selfArt, type CrossMode, type DeviceView } from "../../shell/model";
import { Art, Ic } from "../../ui/icons";
import { cx } from "../../ui/lattice";

const CROSS: Record<CrossMode, string> = { off: "关闭", direct: "直连", relay: "经中继" };

function crossNote(mode: CrossMode): string {
  if (mode === "relay") return "内容端到端加密，n0 公共中继只转发密文；IP 和连接时间等元数据对中继可见。";
  if (mode === "direct") return "不经任何第三方，网络受限时可能连不上。";
  return "只和同一个网络里的设备互发。";
}

export function RouteCard({ device, flowing }: { device: DeviceView; flowing: boolean }) {
  const ctx = useAppContext();
  const { t } = ctx;
  const dots = flowing ? <><i /><i /></> : null;
  const cross = crossMode(ctx.snapshot?.iroh_receive_mode);
  const status = device.online ? t("直接连接") : t("离线");

  return (
    <div className="card route">
      <div className="card-h">
        <h2>{t("连接路线")}</h2>
        <span className="count" style={{ fontSize: 11 }}>{status}{flowing ? ` · ${t("正在传")}` : ""}</span>
      </div>
      <div className="route-line">
        <div className="route-node"><Art id={selfArt(ctx.snapshot?.device_identity.platform)} /><b>{t("这台电脑")}</b></div>
        {device.online ? (
          <div className="route-seg">{dots}<span>{t("局域网")}</span></div>
        ) : (
          <div className="route-seg is-off"><span>{t("上次走局域网")}</span><em className="x"><Ic name="x" size="xs" /></em></div>
        )}
        <div className="route-node"><Art id={device.art} /><b>{device.name}</b></div>
      </div>
      {device.online && device.host && (
        <p className="route-note">
          {t("局域网地址")} <b className="num">{device.host}:{device.port}</b> · {t("不经任何第三方")}
        </p>
      )}
      <p className={cx("route-note", cross === "relay" && "is-warn")}>
        {t("本机跨网收件：")}<b>{t(CROSS[cross])}</b> · {t(crossNote(cross))}
      </p>
    </div>
  );
}
