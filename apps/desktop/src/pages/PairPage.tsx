/* 配对页。pair：别人发来的配对请求、附近还没配对的设备、用收件码互发；
   near:<id>：和这一台走配对三步（PairFlow）。都是真实发现到的设备，附近没有就如实说没有。 */
import { useState } from "react";
import { useAppContext } from "../context/AppContext";
import { copyTextToClipboard, errorMessage } from "../context/helpers";
import { artFor, crossMode, osLabel, unpairedNearby } from "../shell/model";
import { buildDiscoveryCopy } from "../networkPermissionHints";
import { useNav } from "../shell/nav";
import { invokeCommand } from "../tauri";
import { Art, Ic } from "../ui/icons";
import { Empty, cx } from "../ui/lattice";
import { IncomingPairCard } from "./pair/IncomingPairCard";
import { AfterPairing, PairFlow } from "./pair/PairFlow";

export function PairPage({ nearbyId }: { nearbyId?: string }) {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;

  if (nearbyId) {
    const device = ctx.nearbyDevices.find((item) => item.id === nearbyId) ?? null;
    if (device) return <PairFlow device={device} />;
    const trusted = ctx.trustedDevices.some((item) => item.device_id === nearbyId);
    return (
      <div className="page">
        <Empty
          icon="link"
          title={trusted ? t("已经配对过了") : t("它已经不在附近")}
          sub={trusted ? undefined : t("确认两台设备在同一个网络里、对方开着 NekoLattice。")}
          action={trusted
            ? <button type="button" className="btn" onClick={() => nav.go(`dev:${nearbyId}`)}>{t("查看设备")}</button>
            : <button type="button" className="btn" onClick={() => nav.go("pair")}>{t("看看附近的设备")}</button>}
        />
      </div>
    );
  }

  const nearby = unpairedNearby(ctx.trustedDevices, ctx.nearbyDevices);
  // 附近没人时按发现服务的真实状态给排查提示（同一局域网、系统网络权限、改用收件码）
  const discovery = buildDiscoveryCopy(ctx.discoveryStatus, nearby.length, ctx.snapshot?.device_identity.platform);
  return (
    <div className="page narrow">
      {ctx.pendingPairingRequest && <IncomingPairCard request={ctx.pendingPairingRequest} />}
      <section className="group">
        <div className="group-h"><h2>{t("在附近")}</h2><span className="count">{t("{n} 台", { n: nearby.length })}</span></div>
        <div className="list">
          {nearby.map((device) => (
            <button type="button" className="link-row" key={device.id} onClick={() => nav.go(`near:${device.id}`)}>
              <Art id={artFor(device.platform)} />
              <span className="row-main"><strong>{device.name}</strong><span>{osLabel(device.platform)} · {device.host} · {t("未配对")}</span></span>
              <span className="tag">{t("配对")}</span>
              <Ic name="chev" size="sm" className="chev" />
            </button>
          ))}
          {nearby.length === 0 && (
            <div className="row">
              <div className="row-main">
                <strong>{discovery.isError ? t(discovery.emptyTitle) : t("附近还没有发现别的设备")}</strong>
                <span>{t(discovery.emptyBody || "两台设备要在同一个网络里，并且都开着 NekoLattice。")}</span>
              </div>
            </div>
          )}
        </div>
      </section>
      <CodeCard />
      <div style={{ marginTop: 16 }}><AfterPairing /></div>
    </div>
  );
}

/** 不在同一个网络：把自己的收件码给对方，或者填对方的收件码发一次。不配对也能用。 */
function CodeCard() {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const [code, setCode] = useState("");
  const session = ctx.receiveSession;
  const cross = crossMode(ctx.snapshot?.iroh_receive_mode);

  const copyIroh = () => {
    if (!session?.irohConnectionCode) return;
    copyTextToClipboard(session.irohConnectionCode)
      .then(() => nav.toast(t("已复制跨网收件码")))
      .catch((error) => ctx.setError(errorMessage(error)));
  };

  const sendByCode = async () => {
    try {
      const paths = await invokeCommand<string[]>("select_send_files");
      if (!paths.length) return;
      await ctx.sendPathsToCode(code, paths);
    } catch (error) {
      ctx.setError(errorMessage(error));
    }
  };

  return (
    <section className="group">
      <div className="group-h"><h2>{t("用收件码互发")}</h2></div>
      <div className="list">
        <div className="row">
          <div className="row-main">
            <strong>{t("我的收件码")}</strong>
            <span>{session ? t("发给对方，对方就能把文件发到这台电脑") : t("先打开收件才有收件码")}</span>
          </div>
          <div className="confirm-actions">
            <button type="button" className="btn" disabled={!session?.connection_code} onClick={() => void ctx.copyConnectionCode()}>
              <Ic name="copy" size="sm" />{t("局域网")}
            </button>
            {cross !== "off" && (
              <button type="button" className="btn" disabled={!session?.irohConnectionCode} onClick={copyIroh}>
                <Ic name="copy" size="sm" />{t("跨网")}
              </button>
            )}
          </div>
        </div>
        <div className="row">
          <div className="row-main">
            <strong>{t("发到对方的收件码")}</strong>
            <input
              className="input input--text"
              aria-label={t("对方的收件码")}
              placeholder={t("粘贴对方的收件码")}
              value={code}
              onChange={(event) => setCode(event.currentTarget.value)}
              style={{ marginTop: 6, width: "100%" }}
            />
          </div>
          <button type="button" className={cx("btn", code.trim() && "btn--primary")} disabled={!code.trim()} onClick={() => void sendByCode()}>
            {t("选择文件…")}
          </button>
        </div>
      </div>
      {cross === "relay" && (
        <p className="group-foot">{t("跨网经中继：内容端到端加密，n0 公共中继只转发密文；IP 和连接时间等元数据对中继可见。")}</p>
      )}
    </section>
  );
}
