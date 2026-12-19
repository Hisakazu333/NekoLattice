/* 原型 welcomePage()：第一次打开的三步——起名字、打开收件、配对第一台设备。
   每一步的完成状态都读真实设置：名字来自快照，收件看收件会话，配对看可信设备列表。 */
import { useEffect, useRef, type CSSProperties } from "react";
import { useAppContext } from "../context/AppContext";
import { toggleReceive } from "../shell/actions";
import { trustedName, unpairedNearby } from "../shell/model";
import { useNav } from "../shell/nav";
import { welcomeDone } from "../shell/Sidebar";
import { Ic, LogoMark } from "../ui/icons";
import { Switch, cx, useJust } from "../ui/lattice";

export function WelcomePage() {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const done = welcomeDone(ctx);
  const receiving = ctx.receiveSession !== null;
  const first = ctx.trustedDevices[0] ?? null;
  const paired = first !== null;
  const candidate = unpairedNearby(ctx.trustedDevices, ctx.nearbyDevices)[0] ?? null;
  const port = ctx.snapshot?.receive_port ?? ctx.bindPort;
  const busy = ctx.busy === "receive" || ctx.busy === "stop-receive";

  // 进度条从上一次的位置长到现在的位置
  const lastDone = useRef(done);
  const barFrom = lastDone.current;
  const barJ = useJust(done);
  useEffect(() => { lastDone.current = done; }, [done]);
  const named = Boolean(ctx.snapshot?.device_name);
  const jn = useJust(named);
  const jr = useJust(receiving);
  const jp = useJust(paired);

  const pairStep = paired ? (
    <button type="button" className="btn" onClick={() => nav.go(`dev:${first.device_id}`)}>{t("查看")}</button>
  ) : candidate ? (
    <button type="button" className="btn btn--primary" onClick={() => nav.go(`near:${candidate.id}`)}>
      {t("配对{name}", { name: candidate.name })}
    </button>
  ) : (
    <button type="button" className="btn btn--primary" onClick={() => nav.go("pair")}>{t("配对新设备")}</button>
  );

  return (
    <div className="page narrow welcome">
      <div className="wel-hero">
        <LogoMark size={64} />
        <div><h1>{t("欢迎使用")} <span className="burst">NekoLattice</span></h1><p>{t("把你的设备连成一个整体")}</p></div>
      </div>
      <div className="wel-progress">
        <span>{t("完成")} <span className="num">{done} / 3</span></span>
        <div className={cx("bar", done === 3 && "is-done")}>
          <i className={barJ ? "grow" : undefined} style={{ width: `${(done / 3) * 100}%`, "--from": `${(barFrom / 3) * 100}%` } as CSSProperties} />
        </div>
      </div>
      <ol className="wel-steps">
        <li className={cx("wel-step", named && "is-done") + jn}>
          <div className="row-main"><strong>{t("给这台电脑起个名字")}</strong><span>{t("别的设备看到的名字")}</span></div>
          <form onSubmit={(event) => { event.preventDefault(); void ctx.saveDeviceName(); }}>
            <label>
              <span className="sr">{t("名称")}</span>
              <input
                className="input input--text"
                maxLength={32}
                value={ctx.deviceNameInput}
                disabled={ctx.busy === "device-name"}
                onChange={(event) => ctx.setDeviceNameInput(event.currentTarget.value)}
                onBlur={() => {
                  const next = ctx.deviceNameInput.trim();
                  if (next && next !== ctx.snapshot?.device_name) void ctx.saveDeviceName();
                }}
              />
            </label>
          </form>
        </li>
        <li className={cx("wel-step", receiving && "is-done") + jr}>
          <div className="row-main">
            <strong>{t("打开收件")}</strong>
            <span>{receiving ? <>{t("已打开 · 端口")} <span className="num">{port}</span></> : t("让可信设备能发给你")}</span>
          </div>
          <Switch on={receiving} label={t("收件")} disabled={busy} onChange={() => void toggleReceive(ctx)} />
        </li>
        <li className={cx("wel-step", paired && "is-done") + jp}>
          <div className="row-main">
            <strong>{t("配对第一台设备")}</strong>
            <span>{paired ? t("已和{name}配对", { name: trustedName(first) }) : t("两边核对 6 位数字")}</span>
          </div>
          {pairStep}
        </li>
      </ol>
      <div className="wel-promise">
        <span><Ic name="lock" size="sm" />{t("端到端加密")}</span>
        <span><Ic name="shield" size="sm" />{t("没有账号和服务器")}</span>
        <span><Ic name="globe" size="sm" />{t("跨网默认关闭")}</span>
      </div>
      <div className="wel-skip">
        {done === 3 && first ? (
          <button type="button" className="btn btn--primary lg" onClick={() => nav.go(`dev:${first.device_id}`)}>
            {t("去给{name}发文件", { name: trustedName(first) })}
          </button>
        ) : (
          <button type="button" className="btn btn--plain" onClick={() => nav.go("self")}>{t("先跳过，看看这台电脑")}</button>
        )}
      </div>
    </div>
  );
}
