/* 连线台：左边这台电脑，右边另一台设备，背后整块是会动的像素场（ui/pixelField.ts），状态全靠它说。
   引导页和配对页共用。
   到了发文件那一步，整块都是投递区（data-device-drop-id，由 AppContext 的原生拖放处理）。 */
import { useEffect, useRef, type ReactNode } from "react";
import { useAppContext } from "../../context/AppContext";
import { letOthersIn } from "../../shell/actions";
import { selfArt } from "../../shell/model";
import { motionOn } from "../../shell/nav";
import { Art, type ArtId } from "../../ui/icons";
import { cx } from "../../ui/lattice";
import { HomeFolder } from "../../ui/HomeFolder";
import { createPixelField, type FieldMode, type PixelFieldHandle } from "../../ui/pixelField";
import { layoutPixelText } from "../../ui/pixelFont";

export interface StagePeer {
  name: string;
  art: ArtId;
}

export function LinkStage({ mode, peer, code = null, pct = 0, hub = false, built = false, cheers = 0, onHome, onFolder, status, dropId, children }: {
  mode: FieldMode;
  peer: StagePeer | null;
  code?: string | null;
  pct?: number;
  /** 要经过中继：中间多一个节点 */
  hub?: boolean;
  /** 收件文件夹建好了没有，引导第一步用 */
  built?: boolean;
  /** 做成了几件值得庆祝的事，多一件放一次烟花 */
  cheers?: number;
  /** 给了就在这台电脑旁边挂上收件文件夹，点一下打开 */
  onHome?: () => void;
  /** 点舞台中间的大文件夹 */
  onFolder?: () => void;
  /** 画面说的这件事，念给读屏的人听 */
  status: string;
  dropId?: string;
  children?: ReactNode;
}) {
  const ctx = useAppContext();
  const { t, snapshot } = ctx;
  const canvas = useRef<HTMLCanvasElement>(null);
  const field = useRef<PixelFieldHandle | null>(null);
  useEffect(() => {
    if (!canvas.current) return;
    const handle = createPixelField(canvas.current, motionOn);
    field.current = handle;
    return () => { field.current = null; handle.destroy(); };
  }, []);
  useEffect(() => { field.current?.set({ mode, pct, code, hub, built, cheers }); }, [mode, pct, code, hub, built, cheers]);

  return (
    <div className={cx("gd-stage", `is-${mode}`, hub && "has-hub")} data-device-drop-id={dropId}>
      <canvas className="gd-field" ref={canvas} aria-hidden="true" />
      <div className="gd-end">
        <span className="gd-art" data-anchor="self"><Art id={selfArt(snapshot?.device_identity.platform)} /></span>
        {onHome && <button type="button" className="gd-home" aria-label={t("打开文件夹")} title={t("打开文件夹")} onClick={onHome}><HomeFolder /></button>}
        <NameField />
      </div>
      <div className={cx("gd-end", !peer && "is-ghost")}>
        <span className="gd-art" data-anchor="peer" key={peer ? peer.name : ""}><Art id={peer?.art ?? "art-laptop-air"} /></span>
        <strong>{peer?.name ?? <span className="sr">{t("另一台设备")}</span>}</strong>
      </div>
      {/* 画出来的大文件夹、大开关看着就想点，点了要有反应。下面的按钮是同一件事，读屏和键盘走按钮 */}
      {(mode === "off" || (mode === "folder" && onFolder)) && (
        <button type="button" className="gd-tap" tabIndex={-1} aria-hidden="true" disabled={ctx.busy !== null} onClick={() => (mode === "off" ? void letOthersIn(ctx) : onFolder?.())} />
      )}
      {/* 像素字画不了的码用普通文字显示，核对这一步不能没有码 */}
      {code && !layoutPixelText(code) && <b className="gd-pct mono">{code}</b>}
      {/* 传的时候走的是直连还是中继，宿主没有报上来，只能说可能 */}
      {hub && <span className="gd-hub">{t(mode === "send" || mode === "done" ? "可能经 n0 中继" : "n0 中继")}</span>}
      {(mode === "send" || mode === "take") && <b className="gd-pct mono">{pct}%</b>}
      <p className="sr" role="status">{status}{code ? ` ${code}` : ""}</p>
      {children}
    </div>
  );
}

/** 这台电脑的名字：配对和来件时别的设备上显示的就是它。改完按回车或离开输入框就保存，Esc 撤回 */
function NameField() {
  const ctx = useAppContext();
  const { t } = ctx;
  const saved = ctx.snapshot?.device_name ?? "";
  return (
    <input
      className="gd-name"
      aria-label={t("这台电脑的名字")}
      title={t("改名字")}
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
  );
}
