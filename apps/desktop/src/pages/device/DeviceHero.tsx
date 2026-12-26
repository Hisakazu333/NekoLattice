/* 设备身份与管理菜单。发送操作集中在投递区，共享文件夹只有一个打开入口。 */
import { useRef, useState } from "react";
import { useAppContext } from "../../context/AppContext";
import { copyTextToClipboard, errorMessage } from "../../context/helpers";
import { Fingerprint } from "../../ui/Fingerprint";
import { ago, type DeviceView } from "../../shell/model";
import { useNav } from "../../shell/nav";
import { Art, Ic } from "../../ui/icons";
import { cx } from "../../ui/lattice";
import type { TransferDto } from "../../types";
import { WeeklyStats } from "../tasks/WeeklyStats";
import { CtxMenu, type CtxItem } from "./CtxMenu";

export interface DeviceHeroProps {
  device: DeviceView;
  history: TransferDto[];
  onAskUnpair: () => void;
}

export function DeviceHero({ device, history, onAskUnpair }: DeviceHeroProps) {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const [renaming, setRenaming] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const moreRef = useRef<HTMLButtonElement>(null);

  const copyFingerprint = () => {
    copyTextToClipboard(device.fingerprint)
      .then(() => nav.toast(t("已复制 {name} 的设备指纹", { name: device.name })))
      .catch((error) => ctx.setError(errorMessage(error)));
  };

  const items: CtxItem[] = [
    { icon: "pen", label: t("重命名…"), run: () => setRenaming(true) },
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
    ? <><span className="dot dot--live" />{t("在线")}{device.host && <> · {t("局域网")} <bdi className="num">{device.host}</bdi></>}</>
    : <><span className="dot" />{seen ? t("离线 · {ago}在线", { ago: seen }) : t("离线")}</>;

  return (
    <div className={cx("hero device-hero", !device.online && "is-off")}>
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
        <Fingerprint collapsible value={device.fingerprint} success={t("已复制 {name} 的设备指纹", { name: device.name })} />
        <WeeklyStats history={history} />
      </div>
      <button type="button" className="btn btn--icon hero-more" aria-label={t("更多")}
        aria-haspopup="menu" aria-expanded={menu !== null} ref={moreRef} onClick={toggleMenu}>
        <Ic name="more" />
      </button>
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
