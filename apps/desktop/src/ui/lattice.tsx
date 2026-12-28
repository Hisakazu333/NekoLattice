/* 原型里反复用到的小部件：sw()、seg()、group()、prow()、pselect()、emptyBlock()、tier()、just()。
   标记和类名与原型一致，样式在 styles/lattice/*.css。 */
import { useEffect, useRef, type ReactNode } from "react";
import { useAppContext } from "../context/AppContext";
import { Ic, Pix } from "./icons";

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export function Switch({ on, label, onChange, disabled }: {
  on: boolean; label: string; onChange: (next: boolean) => void; disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className="switch"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
    />
  );
}

export function Seg<T extends string>({ label, items, value, onChange, disabled }: {
  label: string;
  items: ReadonlyArray<readonly [T, string]>;
  value: T;
  onChange: (next: T) => void;
  disabled?: boolean | ((value: T) => boolean);
}) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {items.map(([v, text]) => (
        <button
          key={v}
          type="button"
          aria-pressed={value === v}
          disabled={typeof disabled === "function" ? disabled(v) : disabled}
          onClick={() => { if (value !== v) onChange(v); }}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

export function Select<T extends string>({ label, value, options, onChange, mini }: {
  label: string;
  value: T;
  options: ReadonlyArray<readonly [T, string]>;
  onChange: (next: T) => void;
  mini?: boolean;
}) {
  return (
    <label className={mini ? "select select--mini" : "select"}>
      <span className="sr">{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value as T)}>
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
      <Ic name="updown" />
    </label>
  );
}

export function PlannedTag() {
  const { t } = useAppContext();
  return <span className="tag tag--plan">{t("规划中")}</span>;
}

export function AlwaysTag() {
  const { t } = useAppContext();
  return <span className="tag">{t("始终开启")}</span>;
}

const TIER = { read: "只读", write: "会改动", high: "高危" } as const;
export function Tier({ k }: { k: keyof typeof TIER }) {
  const { t } = useAppContext();
  return <span className={`tier tier--${k}`}>{t(TIER[k])}</span>;
}

export function Row({ title, sub, children, className }: {
  title: ReactNode; sub?: ReactNode; children?: ReactNode; className?: string;
}) {
  return (
    <div className={cx("row", className)}>
      <div className="row-main"><strong>{title}</strong>{sub ? <span>{sub}</span> : null}</div>
      {children}
    </div>
  );
}

export function Group({ title, side, foot, children }: {
  title: ReactNode; side?: ReactNode; foot?: ReactNode; children: ReactNode;
}) {
  return (
    <section className="group">
      <div className="group-h"><h2>{title}</h2>{side}</div>
      <div className="list">{children}</div>
      {foot ? <p className="group-foot">{foot}</p> : null}
    </section>
  );
}

export function Empty({ icon, title, sub, action }: {
  icon: string; title: ReactNode; sub?: ReactNode; action?: ReactNode;
}) {
  return (
    <div className="empty">
      <span className="empty-ic"><Pix name={icon} p={4} /></span>
      <strong>{title}</strong>
      {sub ? <p>{sub}</p> : null}
      {action}
    </div>
  );
}

/** 原型的 just()：值和上次提交到界面时不同，就返回 " just"，让这一下播一次状态变化动画。 */
export function useJust(value: unknown): string {
  const committed = useRef<{ value: unknown } | null>(null);
  useEffect(() => { committed.current = { value }; });
  return committed.current && committed.current.value !== value ? " just" : "";
}
