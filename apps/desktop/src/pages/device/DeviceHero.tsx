/* 设备页 hero：插画、名字（悬停出铅笔，就地改备注名）、系统和在线状态、设备指纹（点了复制），
   发送 / 打开共享 / 更多。离线时插画变灰。解除配对从「更多」进，确认放在 hero 下面。 */
import { useRef, useState } from "react";
import { useAppContext } from "../../context/AppContext";
import { copyTextToClipboard, errorMessage } from "../../context/helpers";
import { pickAndSend } from "../../shell/actions";
import { ago, groupFingerprint, type DeviceView } from "../../shell/model";
import { useNav } from "../../shell/nav";
import { Art, Ic } from "../../ui/icons";
import { cx } from "../../ui/lattice";
import { CtxMenu, type CtxItem } from "./CtxMenu";
import type { ShareState } from "../../shell/shareProbe";

export interface DeviceHeroProps {
  device: DeviceView;
  share: ShareState;
  onAskUnpair: () => void;
}

export function DeviceHero({ device, share, onAskUnpair }: DeviceHeroProps) {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const [renaming, setRenaming] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const target = device.nearby;

  const copyFingerprint = () => {
    copyTextToClipboard(device.fingerprint)
      .then(() => nav.toast(t("已复制 {name} 的设备指纹", { name: device.name })))
      .catch((error) => ctx.setError(errorMessage(error)));
  };

  const items: CtxItem[] = [
    { icon: "pen", label: t("重命名…"), run: () => setRenaming(true) },
    { icon: "folderOpen", label: t("发送文件夹…"), run: () => { if (target) void pickAndSend(ctx, target, "folders"); }, disabled: !target },
    { icon: "copy", label: t("复制设备指纹"), run: copyFingerprint },
    "-",
    { icon: "x", label: t("解除配对…"), run: onAskUnpair, danger: true }
  ];

  const toggleMenu = () => {
    if (menu) { setMenu(null); return; }
    const r = moreRef.current?.getBoundingClientRect();
    if (r) setMenu({ x: r.left, y: r.bottom + 4 });
  };

  const seen = device.lastSeenMs ? ago(device.lastSeenMs, t) : "";
  const status = device.online
    ? <><span className="dot dot--live" />{t("在线")}{device.host && <> · {t("局域网")} <span className="num">{device.host}</span></>}</>
    : <><span className="dot" />{seen ? t("离线 · {ago}在线", { ago: seen }) : t("离线")}</>;

  return (
    <div className={cx("hero", !device.online && "is-off")}>
      <div className="hero-art"><Art id={device.art} className="" /></div>
      <div>
        {renaming ? <RenameInput device={device} onDone={() => setRenaming(false)} /> : (
          <div className="hero-name">
            <h1>{device.name}</h1>
            <button type="button" className="btn btn--icon" aria-label={t("重命名")} onClick={() => setRenaming(true)}>
              <Ic name="pen" size="sm" />
            </button>
          </div>
        )}
        <div className="hero-line">
          {device.os && <>{device.os} · </>}
          <span className={cx("hero-status", device.online && "is-on")}>{status}</span>
        </div>
        <button type="button" className="fp fp-btn" title={t("复制设备指纹")} onClick={copyFingerprint}>
          {t("设备指纹")} <span className="mono">{groupFingerprint(device.fingerprint)}</span> <Ic name="copy" size="xs" />
        </button>
        <div className="hero-actions">
          <button
            type="button"
            className="btn btn--primary"
            disabled={!target}
            title={target ? undefined : t("{name} 离线，上线后才能发", { name: device.name })}
            onClick={() => { if (target) void pickAndSend(ctx, target); }}
          >
            {t("发送文件…")}
          </button>
          {share.phase === "open" && (
            <button type="button" className="btn" disabled={!device.online} onClick={() => nav.go(`ws:${device.id}`)}>
              <Ic name="folderOpen" size="sm" />{t("打开「{name}」", { name: share.label })}
            </button>
          )}
          <button
            type="button"
            className="btn btn--icon"
            aria-label={t("更多")}
            aria-haspopup="menu"
            aria-expanded={menu !== null}
            ref={moreRef}
            onClick={toggleMenu}
          >
            <Ic name="more" />
          </button>
        </div>
      </div>
      {menu && (
        <CtxMenu
          title={device.name}
          items={items}
          x={menu.x}
          y={menu.y}
          anchor={moreRef.current}
          onClose={(restoreFocus) => { setMenu(null); if (restoreFocus) moreRef.current?.focus(); }}
        />
      )}
    </div>
  );
}

/** 就地改备注名：回车或移开保存，Esc 放弃；留空保存就清掉备注，回到对方自己起的名字 */
function RenameInput({ device, onDone }: { device: DeviceView; onDone: () => void }) {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const [draft, setDraft] = useState(device.trusted?.alias ?? device.name);
  const done = useRef(false);

  const save = async () => {
    if (done.current) return;
    done.current = true;
    const next = draft.trim();
    const original = device.trusted?.device_name ?? "";
    const alias = next === original ? "" : next;
    if (alias !== (device.trusted?.alias ?? "")) {
      const ok = await ctx.setTrustedDeviceAlias(device.id, alias);
      if (ok) nav.toast(alias ? t("已改名为「{name}」", { name: alias }) : t("已恢复为「{name}」", { name: original }));
    }
    onDone();
  };

  return (
    <input
      className="hero-name-input"
      aria-label={t("设备备注名称")}
      maxLength={32}
      autoFocus
      placeholder={device.trusted?.device_name}
      value={draft}
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setDraft(event.currentTarget.value)}
      onBlur={() => void save()}
      onKeyDown={(event) => {
        if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); }
        if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); done.current = true; onDone(); }
      }}
    />
  );
}
