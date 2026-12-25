import { useEffect, useId, useRef, useState } from "react";
import { useAppContext } from "../context/AppContext";
import { clockLeft } from "../shell/timeLeft";
import { lifetimeLabel, type Lifetime } from "../shell/workspaceAccess";
import { Ic } from "./icons";
import { useDeadline } from "./useDeadline";

interface Term {
  lifetime?: Lifetime;
  end?: number | null;
  compact?: boolean;
}

/** Durations are not inferred from a missing expiry. Old peers can have
 * undated grants that last for one application run OR remain until revoked. */
export function GrantTime({ lifetime, end, compact }: Term) {
  const { t, locale } = useAppContext();
  const { now, expired } = useDeadline(end);
  if (expired) return <span className="state-bad">{t("已过期")}</span>;
  if (end != null) {
    const until = new Date(end);
    const title = t("到 {time}", { time: until.toLocaleTimeString(locale) });
    return <time className="grant-time" dateTime={until.toISOString()} title={title}>
      {t("剩余 {time}", { time: clockLeft(end, now) })}{!compact && <> · {title}</>}
    </time>;
  }
  if (lifetime === "session" && !compact) return <span>{t("共享端退出应用时失效")}</span>;
  return <span>{t(lifetime && lifetime !== "hour" ? lifetimeLabel[lifetime] : "对方未提供有效期")}</span>;
}

export function GrantConditions({ lifetime }: Term) {
  const { t } = useAppContext();
  return <>
    {lifetime === "session" && <>{t("共享端退出应用时失效，关窗口留在后台不算退出。")} </>}
    {lifetime === "hour" && <>{t("授权后 1 小时自动失效。")} </>}
    {lifetime === "standing" && <>{t("重启后仍有效。")} </>}
    {t("撤销授权、更换共享文件夹、关闭共享或解除配对后立即失效。")}
  </>;
}

export function WorkspaceTerm({ level, end, lifetime, terminalOff }: Term & { level: string; terminalOff: boolean }) {
  const { t } = useAppContext();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const note = useId();
  useEffect(() => {
    if (!open) return;
    // On macOS, clicking a native button need not give it keyboard focus.
    const outside = (event: Event) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside);
    };
  }, [open]);
  return (
    <div className="ws-term" ref={root} onKeyDown={event => {
      if (event.key === "Escape" && open) { event.stopPropagation(); setOpen(false); }
    }}>
      <button type="button" className="cap" aria-expanded={open} aria-controls={open ? note : undefined} title={t("有效期")}
        onClick={event => { event.currentTarget.focus({ preventScroll: true }); setOpen(!open); }}>
        <Ic name="lock" size="sm" />{level} · <GrantTime lifetime={lifetime} end={end} compact />
        <Ic name="chev" size="xs" />
      </button>
      {open && <span className="ws-term-note" id={note}>
        <strong>{t("有效期")} · <GrantTime lifetime={lifetime} end={end} /></strong>
        <GrantConditions lifetime={lifetime} />
        {terminalOff && <span className="ws-term-restriction" title={t("对方没有开放远程终端")}>{t("终端未开放")}</span>}
      </span>}
    </div>
  );
}
