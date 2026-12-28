import { useId, useRef, useState, type ReactNode } from "react";
import { useAppContext } from "../../context/AppContext";
import { Ic, Pix } from "../../ui/icons";
import { cx } from "../../ui/lattice";

interface DecisionRowProps {
  icon: "down" | "link" | "key" | "bot" | "inbox";
  title: string;
  meta: ReactNode;
  actions: ReactNode;
  children: ReactNode;
  className?: string;
  /** 授权类请求展开后，确认按钮才会随核对信息一起出现。 */
  review?: boolean;
  confirmation?: ReactNode;
}

export function DecisionRow({ icon, title, meta, actions, children, className, review, confirmation }: DecisionRowProps) {
  const { t } = useAppContext();
  const [open, setOpen] = useState(false);
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const detail = useRef<HTMLDivElement>(null);

  // 展开时聚焦核对内容，不把焦点直接交给授权按钮。
  const reviewRequest = () => {
    setOpen(true);
    requestAnimationFrame(() => {
      const panel = detail.current;
      if (!panel || panel.hidden) return;
      (panel.querySelector("input") ?? panel).focus();
    });
  };

  return (
    <article className={cx("card decide", className)} aria-label={title}
      onKeyDown={event => {
        if (event.key !== "Escape" || !open || confirmation || event.defaultPrevented) return;
        event.stopPropagation();
        setOpen(false);
        trigger.current?.focus();
      }}
    >
      {confirmation ?? (
        <>
          <div className="task-head">
            <button type="button" className="task-toggle" ref={trigger}
              aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
              <span className="task-icon" aria-hidden="true"><Pix name={icon} /></span>
              <span>
                <span className="task-title"><bdi>{title}</bdi><Ic name="chev" size="sm" /></span>
                <span className="task-meta">{meta}</span>
              </span>
            </button>
            {!(review && open) && (
              <div className="actions">
                {actions}
                {review && <button type="button" className="btn btn--primary" aria-controls={id}
                  onClick={reviewRequest}>{t("查看申请")}</button>}
              </div>
            )}
          </div>
          <div className="task-detail" id={id} ref={detail} tabIndex={-1} hidden={!open}>
            {open && children}
          </div>
        </>
      )}
    </article>
  );
}
