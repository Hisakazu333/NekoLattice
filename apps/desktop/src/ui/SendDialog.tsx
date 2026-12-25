import { useLayoutEffect, useRef, type ReactNode } from "react";
import { useAppContext } from "../context/AppContext";
import { Ic } from "./icons";
import { useNav } from "../shell/nav";

/** Native modal keeps keyboard focus and pointer events inside the current send. */
export function SendDialog({ title, close, children, locked = false, closeLabel }: {
  title: string;
  close: () => void;
  children: ReactNode;
  locked?: boolean;
  closeLabel?: string;
}) {
  const { t } = useAppContext();
  const nav = useNav();
  const alerts = nav.toasts.filter(item => item.tone === "error" && !item.leaving);
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    dialog.querySelector<HTMLElement>("[data-initial]")?.focus();
    return () => dialog.close();
  }, []);
  return (
    <dialog className="send-dialog" ref={ref} aria-label={title}
      onCancel={event => { event.preventDefault(); if (!locked) close(); }}
      onClick={event => {
        if (locked || event.target !== event.currentTarget) return;
        const r = event.currentTarget.getBoundingClientRect();
        if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) close();
      }}>
      <header className="card-h">
        <h2>{title}</h2>
        <button className="btn btn--plain btn--icon" type="button" disabled={locked} aria-label={closeLabel || t("关闭")} title={closeLabel || t("关闭")} onClick={close}><Ic name="x" /></button>
      </header>
      {/* A native modal sits above the shell toast layer. Keep background failures visible. */}
      {alerts.map(item => <div key={item.id} className="dialog-alert" role="alert">
        <Ic name="alert" size="sm" />
        <span>{item.msg}</span>
        <button type="button" className="btn btn--plain btn--icon" onClick={() => nav.dismissToast(item.id)}
          aria-label={t("关闭")}><Ic name="x" size="xs" /></button>
      </div>)}
      {children}
    </dialog>
  );
}
