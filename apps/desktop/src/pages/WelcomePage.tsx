/* 开始使用：第一次打开时带用户走到「发出第一个文件」。
   每一步都读真实状态，不预先打勾：
   1. 另一台设备也打开 NekoLattice —— 局域网里发现了没配对的设备，或者已经有可信设备；
   2. 配对 —— 至少有一台可信设备；
   3. 发第一个文件 —— 记录里有一次成功发出。
   名字不算一步：它一开始就有，这里只让用户确认别的设备上会看到什么。
   收件关着或设成不让附近设备发现时，第一步就卡住，直接在这一步里给出打开的按钮。 */
import { useAppContext } from "../context/AppContext";
import { errorMessage } from "../context/helpers";
import { buildDiscoveryCopy } from "../networkPermissionHints";
import { toggleReceive, pickAndSend } from "../shell/actions";
import { artFor, trustedName, unpairedNearby } from "../shell/model";
import { useNav } from "../shell/nav";
import { invokeCommand } from "../tauri";
import { Art, Ic, LogoMark, Spinner } from "../ui/icons";
import { cx, useJust } from "../ui/lattice";
import { isOk } from "./device/deviceData";

export function WelcomePage() {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const receiving = ctx.receiveSession !== null;
  const visible = ctx.snapshot?.discovery_enabled ?? true;
  const nearby = unpairedNearby(ctx.trustedDevices, ctx.nearbyDevices);
  const first = ctx.trustedDevices[0] ?? null;
  const firstOnline = first ? ctx.nearbyDevices.find((item) => item.id === first.device_id) ?? null : null;

  const found = nearby.length > 0 || first !== null;
  const paired = first !== null;
  const sent = ctx.transfers.some((item) => item.direction === "send" && isOk(item.status));
  const now = !found ? 1 : !paired ? 2 : !sent ? 3 : 0;
  const j1 = useJust(found);
  const j2 = useJust(paired);
  const j3 = useJust(sent);
  const discovery = buildDiscoveryCopy(ctx.discoveryStatus, nearby.length, ctx.snapshot?.device_identity.platform);

  const openDownloads = () => {
    invokeCommand<void>("open_project_page", { page: "releases" }).catch((error) => ctx.setError(errorMessage(error)));
  };
  const step = (n: number, done: boolean) => cx("wel-step", done && "is-done", now === n && "is-now");

  return (
    <div className="page narrow welcome">
      <div className="wel-hero">
        <LogoMark size={64} />
        <div>
          <h1>{t("欢迎使用")} <span className="burst">NekoLattice</span></h1>
          <p>{t("在你自己的设备之间直接传文件，不经过任何服务器。")}</p>
        </div>
      </div>

      <NameRow />

      <ol className="wel-steps">
        <li className={step(1, found) + j1}>
          <div className="row-main">
            <strong>{t("在另一台设备上也打开 NekoLattice")}</strong>
            <span>{found ? t("找到了 {name}", { name: first ? trustedName(first) : nearby[0].name }) : t("两台设备连同一个 Wi‑Fi 或有线网络。")}</span>
          </div>
          {!found && <button type="button" className="btn" onClick={openDownloads}><Ic name="ext" size="sm" />{t("下载 NekoLattice")}</button>}
          {!found && (
            <div className="wel-detail">
              {!receiving ? (
                <div className="wel-block">
                  <span>{t("收件关着，附近的设备看不到这台电脑。")}</span>
                  <button type="button" className="btn btn--primary" disabled={ctx.busy === "receive"} onClick={() => void toggleReceive(ctx)}>{t("打开收件")}</button>
                </div>
              ) : !visible ? (
                <div className="wel-block">
                  <span>{t("已设为不让附近的设备发现这台电脑。")}</span>
                  <button type="button" className="btn btn--primary" onClick={() => void ctx.updateDiscoveryEnabled(true)}>{t("让它们发现")}</button>
                </div>
              ) : (
                <div className="wel-find">
                  {discovery.isError ? <Ic name="alert" size="sm" /> : <Spinner />}
                  <span>{discovery.isError ? t(discovery.emptyTitle) : t("正在找附近的设备…")}</span>
                  {discovery.isError && discovery.emptyBody && <small>{t(discovery.emptyBody)}</small>}
                </div>
              )}
            </div>
          )}
        </li>

        <li className={step(2, paired) + j2}>
          <div className="row-main">
            <strong>{t("配对，核对 6 位数字")}</strong>
            <span>{paired ? t("已和 {name} 配对", { name: trustedName(first) }) : t("两边会显示同一串数字，一样就在对方那边点「接受」。")}</span>
          </div>
          <span />
          {!paired && nearby.length > 0 && (
            <div className="wel-detail wel-found">
              {nearby.slice(0, 3).map((device) => (
                <button type="button" className="btn btn--primary" key={device.id} onClick={() => nav.go(`near:${device.id}`)}>
                  <Art id={artFor(device.platform)} />{t("配对{name}", { name: device.name })}
                </button>
              ))}
            </div>
          )}
        </li>

        <li className={step(3, sent) + j3}>
          <div className="row-main">
            <strong>{t("发第一个文件")}</strong>
            <span>{sent ? t("已经发出过文件了") : t("把文件拖到侧栏里的设备上，或在设备页里选文件。")}</span>
          </div>
          {paired && !sent ? (
            <button
              type="button"
              className="btn btn--primary"
              disabled={!firstOnline}
              title={firstOnline ? undefined : t("{name} 离线，等它上线再发", { name: trustedName(first) })}
              onClick={() => { if (firstOnline) void pickAndSend(ctx, firstOnline); }}
            >
              {t("给 {name} 发文件…", { name: trustedName(first) })}
            </button>
          ) : <span />}
        </li>
      </ol>

      <div className="wel-skip">
        {now === 0 && first ? (
          <button type="button" className="btn btn--primary lg" onClick={() => nav.go(`dev:${first.device_id}`)}>
            {t("打开 {name}", { name: trustedName(first) })}
          </button>
        ) : (
          <button type="button" className="btn btn--plain" onClick={() => nav.go("self")}>{t("先跳过")}</button>
        )}
      </div>
    </div>
  );
}

/** 这台电脑的名字：配对和来件时别的设备上显示的就是它。改完按回车或离开输入框就保存，Esc 撤回 */
function NameRow() {
  const ctx = useAppContext();
  const { t } = ctx;
  const saved = ctx.snapshot?.device_name ?? "";
  return (
    <label className="wel-name">
      <span>{t("别的设备上会显示为")}</span>
      <input
        className="input input--text"
        maxLength={32}
        value={ctx.deviceNameInput}
        disabled={ctx.busy === "device-name" || !ctx.snapshot}
        onChange={(event) => ctx.setDeviceNameInput(event.currentTarget.value)}
        onBlur={() => {
          const next = ctx.deviceNameInput.trim();
          if (!next) ctx.setDeviceNameInput(saved);
          else if (next !== saved) void ctx.saveDeviceName();
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
          if (event.key === "Escape") { event.preventDefault(); ctx.setDeviceNameInput(saved); }
        }}
      />
    </label>
  );
}
