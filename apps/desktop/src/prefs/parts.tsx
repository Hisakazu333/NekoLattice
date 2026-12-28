/* 设置各分类共用的小块：收件码框、带勾的说明行、内联二次确认。标记照原型 PANE_BODY。 */
import type { ReactNode } from "react";
import { Ic } from "../ui/icons";
import { copyTextToClipboard } from "../context/helpers";
import { useNav } from "../shell/nav";
import { useAppContext } from "../context/AppContext";

/** 原型的 trayName()：macOS 叫菜单栏，其余叫任务栏通知区域 */
export function trayName(platform: string | undefined): string {
  return /mac|darwin/i.test(platform ?? "") ? "菜单栏" : "任务栏通知区域";
}

/** 跨网收件三种方式的说明；中继那条必须保留「对 n0 公共中继可见」的披露 */
export function crossNote(mode: string): string {
  if (mode === "relay") return "内容端到端加密；元数据对中继可见：n0 公共中继能看到 IP 和连接时间。";
  if (mode === "direct") return "只尝试直连。旧版发送端仍可能连接 n0，暴露 IP 和连接时间。";
  return "只和同一个网络里的设备互发。";
}

/** 暂存副本和已导入文件在不同的目录，分别由宿主返回的子目录定位。 */
export function bundleParent(path: string | null | undefined): string | null {
  if (!path) return null;
  return path.replace(/[\\/]+$/, "").replace(/[\\/][^\\/]+$/, "") || null;
}

export function useCopy() {
  const nav = useNav();
  const { t, setError } = useAppContext();
  return (text: string, done: string) => {
    copyTextToClipboard(text)
      .then(() => nav.toast(t(done), { icon: "copy" }))
      .catch(() => setError(t("复制失败，请手动选中复制")));
  };
}

export function CodeBox({ title, code, done }: { title: string; code: string; done: string }) {
  const copy = useCopy();
  const { t } = useAppContext();
  return (
    <div className="row stack">
      <div className="row-main"><strong>{title}</strong></div>
      <div className="code-box">
        <span className="mono">{code}</span>
        <button type="button" className="btn btn--plain" onClick={() => copy(code, done)}><Ic name="copy" size="sm" />{t("复制")}</button>
      </div>
    </div>
  );
}

export function OkRow({ title, sub }: { title: ReactNode; sub?: ReactNode }) {
  return (
    <div className="row">
      <div className="row-lead">
        <span className="ok-dot"><Ic name="check" size="xs" /></span>
        <div className="row-main"><strong>{title}</strong>{sub ? <span>{sub}</span> : null}</div>
      </div>
    </div>
  );
}

/** 危险操作前的内联确认行：红底、取消在左、确认在右（原型 terminal-yes 那一行） */
export function ConfirmRow({ title, sub, yes, onNo, onYes, busy }: {
  title: string; sub: string; yes: string; onNo: () => void; onYes: () => void; busy?: boolean;
}) {
  const { t } = useAppContext();
  return (
    <div className="row stack confirm" role="alertdialog" aria-label={title}
      onKeyDown={event => {
        if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
        event.stopPropagation();
        event.preventDefault();
        if (!busy) onNo();
      }}>
      <div className="row-main"><strong>{title}</strong><span>{sub}</span></div>
      <div className="confirm-actions">
        <button type="button" className="btn" autoFocus disabled={busy} onClick={onNo}>{t("取消")}</button>
        <button type="button" className="btn btn--danger-solid" disabled={busy} onClick={onYes}>{yes}</button>
      </div>
    </div>
  );
}
