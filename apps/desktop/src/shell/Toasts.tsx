/* 提示条：照原型 toast()。AppContext 里的提示和错误也从这里冒出来（经 t() 翻译；宿主报的错没有词条时原样显示），
   出错的那条留得久一些、用红色图标。 */
import { useEffect } from "react";
import { useAppContext } from "../context/AppContext";
import { Ic } from "../ui/icons";
import { cx } from "../ui/lattice";
import { useNav } from "./nav";

export function Toasts() {
  const { toast: ctxToast, error, setToast, setError, t } = useAppContext();
  const nav = useNav();

  useEffect(() => {
    if (!ctxToast) return;
    nav.toast(t(ctxToast));
    setToast(null);
  }, [ctxToast, nav, setToast, t]);

  useEffect(() => {
    if (!error || document.querySelector(".send-dialog[open]")) return;
    nav.toast(t(error), { icon: "alert", tone: "error" });
    setError(null);
  }, [error, nav, setError, t]);

  return (
    <div className="toasts" id="toasts" aria-live="polite">
      {nav.toasts.map((item) => (
        <div
          key={item.id}
          role={item.tone === "error" ? "alert" : "status"}
          className={cx("toast", item.undo && "has-undo", item.tone === "error" && "is-error", item.leaving && "is-leaving")}
        >
          <Ic name={item.icon ?? "checkCircle"} className={item.icon ? "muted" : undefined} />
          <span>{item.msg}</span>
          {item.undo && (
            <button
              type="button"
              className="toast-undo"
              onClick={() => { nav.dismissToast(item.id); item.undo?.(); nav.toast(t("已撤销"), { icon: "undo" }); }}
            >
              {t("撤销")}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
