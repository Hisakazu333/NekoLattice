/* 文件行的右键菜单：照原型 ctxMenu() / openCtx() 的 .ctx 标记。
   挂到 body 上，避免被 .ws 的进场动画（transform）改变 fixed 定位；Esc 关闭，上下键在可用项之间移动。 */
import { useEffect, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { Ic, type IconName } from "../../ui/icons";
import { cx } from "../../ui/lattice";

export type CtxItem =
  | "-"
  | { icon: IconName; label: string; run: () => void; danger?: boolean; disabled?: boolean; title?: string };

export interface CtxMenu {
  x: number;
  y: number;
  title: string;
  items: CtxItem[];
}

export function WsContextMenu({ menu, onClose }: { menu: CtxMenu; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    el.style.left = `${Math.max(8, Math.min(menu.x, window.innerWidth - rect.width - 8))}px`;
    el.style.top = `${Math.max(8, Math.min(menu.y, window.innerHeight - rect.height - 8))}px`;
    el.querySelector<HTMLButtonElement>(".ctx-item:not(:disabled)")?.focus();
  }, [menu]);

  useEffect(() => {
    const onDown = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) onClose();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      event.preventDefault();
      const items = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>(".ctx-item:not(:disabled)") ?? []);
      if (!items.length) return;
      const at = items.indexOf(document.activeElement as HTMLButtonElement);
      const step = event.key === "ArrowDown" ? 1 : -1;
      items[(at + step + items.length) % items.length]?.focus();
    };
    window.addEventListener("mousedown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", onClose);
    window.addEventListener("blur", onClose);
    return () => {
      window.removeEventListener("mousedown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", onClose);
      window.removeEventListener("blur", onClose);
    };
  }, [onClose]);

  return createPortal(
    <div className="ctx" ref={ref} role="menu" aria-label={menu.title}>
      <div className="ctx-h">{menu.title}</div>
      {menu.items.map((item, index) => (item === "-"
        ? <div key={`sep-${index}`} className="ctx-sep" role="separator" />
        : (
          <button
            key={item.label}
            type="button"
            className={cx("ctx-item", item.danger && "is-danger")}
            role="menuitem"
            disabled={item.disabled}
            title={item.title}
            onClick={() => { onClose(); item.run(); }}
          >
            <Ic name={item.icon} size="sm" />
            <span>{item.label}</span>
          </button>
        )))}
    </div>,
    document.body
  );
}
