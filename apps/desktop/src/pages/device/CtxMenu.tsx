/* 原型的 ctxMenu() / openCtx()：.ctx > .ctx-h、.ctx-item、.ctx-sep、.ctx-item.is-danger。
   挂在按钮下面或鼠标位置，贴着窗口边缘收进来；Esc、点别处、窗口变化或内容滚动都会关上。 */
import { useEffect, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { Ic, type IconName } from "../../ui/icons";
import { cx } from "../../ui/lattice";

export type CtxItem =
  | "-"
  | { icon: IconName; label: string; run: () => void; danger?: boolean; disabled?: boolean };

export interface CtxMenuProps {
  title: string;
  items: CtxItem[];
  x: number;
  y: number;
  /** 打开它的按钮：在按钮上按下不算「点别处」，由按钮自己切换开关 */
  anchor?: HTMLElement | null;
  onClose: (restoreFocus: boolean) => void;
}

export function CtxMenu({ title, items, x, y, anchor, onClose }: CtxMenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useLayoutEffect(() => {
    close.current = onClose;
  });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.left = `${Math.max(8, Math.min(x, window.innerWidth - r.width - 8))}px`;
    el.style.top = `${Math.max(8, Math.min(y, window.innerHeight - r.height - 8))}px`;
    el.querySelector<HTMLButtonElement>(".ctx-item:not(:disabled)")?.focus();
  }, [x, y]);

  useEffect(() => {
    const onDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (ref.current?.contains(target) || anchor?.contains(target)) return;
      close.current(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        close.current(true);
        return;
      }
      if (event.key === "Tab") { close.current(false); return; }
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      const list = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>(".ctx-item:not(:disabled)") ?? []);
      if (!list.length) return;
      event.preventDefault();
      const at = list.indexOf(document.activeElement as HTMLButtonElement);
      const step = event.key === "ArrowDown" ? 1 : -1;
      list[(at + step + list.length) % list.length].focus();
    };
    const onMove = () => close.current(false);
    const content = document.getElementById("content");
    document.addEventListener("mousedown", onDown, true);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", onMove);
    content?.addEventListener("scroll", onMove);
    return () => {
      document.removeEventListener("mousedown", onDown, true);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", onMove);
      content?.removeEventListener("scroll", onMove);
    };
  }, [anchor]);

  return createPortal(
    <div className="ctx" role="menu" aria-label={title} ref={ref} style={{ left: x, top: y }}>
      <div className="ctx-h">{title}</div>
      {items.map((item, index) => (item === "-"
        ? <div key={`sep-${index}`} className="ctx-sep" role="separator" />
        : (
          <button
            key={item.label}
            type="button"
            role="menuitem"
            className={cx("ctx-item", item.danger && "is-danger")}
            disabled={item.disabled}
            onClick={() => { close.current(false); item.run(); }}
          >
            <Ic name={item.icon} size="sm" />
            <span>{item.label}</span>
          </button>
        )))}
    </div>,
    document.getElementById("win") ?? document.body
  );
}
