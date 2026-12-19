/* 原型 capsPage()：「能力」。算力和应用工具都还没有后端，整页标「规划中」：
   只列这台电脑和真实的可信设备（都还没有开放），不显示任何示例的显存、模型或速度。 */
import { useAppContext } from "../context/AppContext";
import { useDeviceViews } from "../shell/model";
import { useNav } from "../shell/nav";
import { Ic, Pix } from "../ui/icons";
import { PlannedTag, Tier } from "../ui/lattice";

export function CapsPage() {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const devices = useDeviceViews(ctx);
  const selfName = ctx.snapshot?.device_name || t("这台电脑");

  return (
    <div className="page">
      <div className="card">
        <div className="card-h">
          <h2>{t("可用的算力")}<PlannedTag /></h2>
          <button type="button" className="btn" style={{ marginLeft: "auto" }} onClick={() => nav.openPrefs("caps")}>{t("开放这台电脑…")}</button>
        </div>
        <div className="lattice">
          <div className="lat-group">
            <div className="lat-h" style={{ color: "var(--text-2)" }}>{t("没有开放")}</div>
            <div className="lat-runs">
              <button type="button" className="lat-run" onClick={() => nav.openPrefs("caps")} aria-label={t("{name}，没有开放", { name: selfName })}>
                <span className="lat-cells is-closed" aria-hidden="true" />
                <small><b>{selfName}</b> · {t("自己")}</small>
              </button>
              {devices.map((device) => (
                <button
                  type="button"
                  className="lat-run"
                  key={device.id}
                  onClick={() => nav.go(`dev:${device.id}`)}
                  aria-label={t("{name}，没有开放", { name: device.name })}
                >
                  <span className="lat-cells is-closed" aria-hidden="true" />
                  <small><b>{device.name}</b>{device.online ? "" : ` · ${t("离线")}`}</small>
                </button>
              ))}
            </div>
            <div className="lat-sum is-mute" />
          </div>
        </div>
      </div>
      <div className="grid2" style={{ marginTop: 16, gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
        <div className="col">
          <div className="card">
            <div className="card-h"><h2>{t("正在运行")}</h2></div>
            <div className="resolved" style={{ padding: "6px 0 4px" }}><Ic name="chip" size="sm" />{t("没有任务在跑")}</div>
          </div>
        </div>
        <div className="col">
          <div className="card">
            <div className="card-h"><h2>{t("应用工具")}<PlannedTag /></h2></div>
            <div className="tool-row is-off">
              <span className="icon-tile"><Pix name="screen" /></span>
              <span className="row-main"><strong>{t("屏幕操控")}<PlannedTag /></strong><span>{t("默认关闭")}</span></span>
              <Tier k="high" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
