/* 设备页 hero：照原型 devicePage() 的 .hero。插画、名字（备注名可就地改）、能力胶囊、设备指纹、
   发送 / 打开共享 / 更多，右边是本周往来统计。离线时插画变灰。 */
import { useRef, useState, type FormEvent } from "react";
import { useAppContext } from "../../context/AppContext";
import { copyTextToClipboard, errorMessage } from "../../context/helpers";
import { pickAndSend } from "../../shell/actions";
import { ago, groupFingerprint, type DeviceView } from "../../shell/model";
import { useNav } from "../../shell/nav";
import { Art, Ic } from "../../ui/icons";
import { cx } from "../../ui/lattice";
import { CtxMenu, type CtxItem } from "./CtxMenu";
import type { ShareState } from "./hooks";

export interface DeviceHeroProps {
  device: DeviceView;
  share: ShareState;
  stats: Array<[string, string]>;
  /** 最近一次成功往来走的是已认证加密会话 */
  encrypted: boolean;
  onAskUnpair: () => void;
}

export function DeviceHero({ device, share, stats, encrypted, onAskUnpair }: DeviceHeroProps) {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const [renaming, setRenaming] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const target = device.nearby;
  const seen = device.lastSeenMs ? ago(device.lastSeenMs) : "";

  const copyFingerprint = () => {
    copyTextToClipboard(device.fingerprint)
      .then(() => nav.toast(t("已复制 {name} 的设备指纹", { name: device.name })))
      .catch((error) => ctx.setError(errorMessage(error)));
  };

  const items: CtxItem[] = [
    { icon: "pen", label: t("重命名…"), run: () => setRenaming(true) },
    { icon: "folderOpen", label: t("发送文件夹…"), run: () => { if (target) void pickAndSend(ctx, target, "folders"); }, disabled: !target },
    "-",
    { icon: "copy", label: t("复制设备指纹"), run: copyFingerprint },
    "-",
    { icon: "x", label: t("解除配对…"), run: onAskUnpair, danger: true }
  ];

  const toggleMenu = () => {
    if (menu) { setMenu(null); return; }
    const r = moreRef.current?.getBoundingClientRect();
    if (r) setMenu({ x: r.left, y: r.bottom + 4 });
  };

  const line = [device.os, device.host].filter(Boolean);

  return (
    <div className={cx("hero", !device.online && "is-off")}>
      <div className="hero-art"><Art id={device.art} className="" /></div>
      <div>
        {renaming ? <RenameForm device={device} onDone={() => setRenaming(false)} /> : <h1>{device.name}</h1>}
        <div className="hero-line">
          {device.os}
          {line.length > 1 && " · "}
          {device.host && <span className="num">{device.host}</span>}
        </div>
        <div className="caps">
          {device.online ? (
            <>
              <span className="cap cap--ok"><span className="dot dot--live" />{t("在线")}</span>
              <span className="cap"><Ic name="wifi" size="sm" />{t("局域网")}</span>
              {encrypted && <span className="cap"><Ic name="lock" size="sm" />{t("已认证加密")}</span>}
            </>
          ) : (
            <span className="cap cap--off">
              <span className="dot" style={{ color: "var(--text-3)" }} />
              {seen ? t("离线 · {ago}在线", { ago: seen }) : t("离线")}
            </span>
          )}
        </div>
        <div className="fp">{t("设备指纹")} <span className="mono">{groupFingerprint(device.fingerprint)}</span></div>
        <div className="hero-actions">
          <button
            type="button"
            className="btn btn--primary"
            disabled={!target}
            onClick={() => { if (target) void pickAndSend(ctx, target); }}
          >
            {t("发送文件…")}
          </button>
          {share.phase === "open" && (
            <button type="button" className="btn" disabled={!device.online} onClick={() => nav.go(`ws:${device.id}`)}>
              <Ic name="link" size="sm" />{t("打开「{name}」", { name: share.label })}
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
      <div className="stats">
        {stats.map(([value, label]) => <div className="stat" key={label}><b>{value}</b><span>{label}</span></div>)}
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

/** 就地改备注名：留空保存就清掉备注，回到对方自己起的名字 */
function RenameForm({ device, onDone }: { device: DeviceView; onDone: () => void }) {
  const ctx = useAppContext();
  const { t } = ctx;
  const [draft, setDraft] = useState(device.trusted?.alias ?? "");
  const [saving, setSaving] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      await ctx.setTrustedDeviceAlias(device.id, draft.trim());
    } finally {
      setSaving(false);
      onDone();
    }
  };

  return (
    <form
      className="hero-actions"
      style={{ marginTop: 0 }}
      onSubmit={(event) => void submit(event)}
      onKeyDown={(event) => {
        if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onDone(); }
      }}
    >
      <input
        className="input input--text"
        aria-label={t("设备备注名称")}
        maxLength={32}
        autoFocus
        placeholder={device.trusted?.device_name}
        value={draft}
        onChange={(event) => setDraft(event.currentTarget.value)}
      />
      <button type="submit" className="btn btn--primary" disabled={saving}>{t("保存")}</button>
      <button type="button" className="btn" onClick={onDone}>{t("取消")}</button>
    </form>
  );
}
