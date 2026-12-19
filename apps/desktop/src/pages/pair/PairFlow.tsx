/* 原型 pairPage() 的三步：发出配对请求 → 核对两边的数字 → 可以互发了。
   请求走 request_device_pairing，要先打开收件；对方接受后它出现在可信设备里就算完成。
   等待时显示的数字是宿主按两边设备钥匙算出来的 pairing_code，对方屏幕上应该是同一串。 */
import { useState } from "react";
import { useAppContext } from "../../context/AppContext";
import { pickAndSend } from "../../shell/actions";
import { useHostShare } from "../../shell/hostShare";
import { groupFingerprint, osLabel, artFor, trustedName } from "../../shell/model";
import { useNav } from "../../shell/nav";
import type { DeviceDto } from "../../types";
import { Art, Ic, Pix, Spinner } from "../../ui/icons";
import { cx, useJust } from "../../ui/lattice";

type Phase = "idle" | "waiting" | "done";

export function PairFlow({ device }: { device: DeviceDto }) {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const [waiting, setWaiting] = useState(false);
  const trusted = ctx.trustedDevices.find((item) => item.device_id === device.id) ?? null;
  const phase: Phase = trusted ? "done" : waiting ? "waiting" : "idle";
  const receiving = ctx.receiveSession !== null;
  const name = trusted ? trustedName(trusted) : device.name;
  const jHero = useJust(phase === "done");
  const jSteps = useJust(phase);

  const start = async () => {
    setWaiting(true);
    try {
      await ctx.requestPairing(device);
    } finally {
      setWaiting(false);
    }
  };

  return (
    <div className="page">
      <div className={cx("hero", phase !== "done" && "is-ghost") + jHero}>
        <div className="hero-art"><Art id={artFor(device.platform)} className="" /></div>
        <div>
          <h1>{name}</h1>
          <div className="hero-line">{osLabel(device.platform)} · <span className="num">{device.host}</span></div>
          <div className="caps">
            {phase === "done" ? (
              <>
                <span className="cap cap--ok"><span className="dot dot--live" />{t("已配对 · 在线")}</span>
                <span className="cap"><Ic name="wifi" size="sm" />{t("局域网")}</span>
              </>
            ) : (
              <>
                <span className="cap"><span className="dot" style={{ color: "var(--text-3)" }} />{t("在附近 · 未配对")}</span>
                <span className="cap"><Ic name="wifi" size="sm" />{t("同一个局域网")}</span>
              </>
            )}
          </div>
          {phase === "done" && trusted && (
            <div className="fp">{t("设备指纹")} <span className="mono">{groupFingerprint(trusted.public_key_fingerprint)}</span> · {t("已核对")}</div>
          )}
        </div>
      </div>

      <div className="pair">
        <div className="card">
          <div className="card-h"><h2>{t("配对")}</h2></div>
          <div className={"steps" + jSteps}>
            <div className={cx("step", phase === "idle" ? "is-now" : "is-done")}>
              <div>
                <strong>{t("发出配对请求")}</strong>
                <span>{receiving ? t("{name} 上会弹出确认", { name }) : t("先打开收件，对方才能回应")}</span>
                {phase === "idle" && (
                  <div style={{ marginTop: 10 }}>
                    <button
                      type="button"
                      className="btn btn--primary lg"
                      disabled={!receiving || ctx.busy === "pair" || !device.public_key_fingerprint}
                      onClick={() => void start()}
                    >
                      {t("配对{name}", { name })}
                    </button>
                  </div>
                )}
              </div>
            </div>
            <div className={cx("step", phase === "waiting" && "is-now", phase === "done" && "is-done")}>
              <div>
                <strong>{t("核对两边的数字")}</strong>
                <span>{t("两边数字一样，对方点「接受」")}</span>
                {phase === "waiting" && (
                  <>
                    <div className="pair-code">{device.pairing_code ?? "—"}</div>
                    <span style={{ display: "flex", alignItems: "center", gap: 8, color: "var(--text-2)" }}>
                      <Spinner />{t("等待{name}确认…", { name })}
                    </span>
                  </>
                )}
              </div>
            </div>
            <div className={cx("step", phase === "done" && "is-done")}>
              <div>
                <strong>{t("可以互发了")}</strong>
                <span>{phase === "done" ? t("已配对") : t("配对后出现在「设备」里")}</span>
                {phase === "done" && (
                  <div style={{ marginTop: 10, display: "flex", gap: 8 }}>
                    <button type="button" className="btn btn--primary" onClick={() => void pickAndSend(ctx, device)}>{t("发送文件…")}</button>
                    <button type="button" className="btn" onClick={() => nav.go(`dev:${device.id}`)}>{t("查看设备")}</button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
        <AfterPairing />
      </div>
    </div>
  );
}

/** 「配对之后」：只写现在真实生效的规则——收件方式和共享文件夹都按本机当前设置说 */
export function AfterPairing() {
  const ctx = useAppContext();
  const { t } = ctx;
  const host = useHostShare();
  const policy = ctx.receivePolicy === "auto_accept_trusted"
    ? t("来件直接收下")
    : ctx.receivePolicy === "block_all" ? t("来件全部拒收") : t("来件先问你");
  const share = host?.enabled && host.shared_root_label
    ? t(host.terminal_enabled ? "可以打开「{name}」和远程终端" : "可以打开「{name}」", { name: host.shared_root_label })
    : t("不开放共享文件夹和终端");

  return (
    <div className="card">
      <div className="card-h"><h2>{t("配对之后")}</h2></div>
      <div className="offer-row"><span className="icon-tile ctile c-blue"><Pix name="shield" /></span><div><strong>{t("记住对方的设备钥匙")}</strong></div><span /></div>
      <div className="offer-row"><span className="icon-tile ctile c-blue"><Pix name="inbox" /></span><div><strong>{policy}</strong></div><span /></div>
      <div className="offer-row"><span className="icon-tile ctile c-blue"><Pix name="lock" /></span><div><strong>{share}</strong></div><span /></div>
    </div>
  );
}
