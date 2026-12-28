/* 位置栏和右侧按钮：照原型 wsPage() 的 .ws-tools / .crumbs。
   位置栏保留可用。下方显示当前授权的任务入口，任务跟随窗口。 */
import { Fragment } from "react";
import { Ic, Spinner } from "../../ui/icons";
import type { Workspace } from "./useWorkspace";
import type { Translate } from "./types";
import { segmentsOf } from "./utils";
import { copyPercent, copyPhase } from "./copy";
import { useNav } from "../../shell/nav";

export function WsTools({ ws, rootLabel, t }: { ws: Workspace; rootLabel: string; t: Translate }) {
  const { go } = useNav();
  const first = ws.tasks[0];
  const percent = first && copyPercent(first);
  const segments = segmentsOf(ws.path);
  const here = segments[segments.length - 1];
  return (
    <>
    <div className="ws-tools">
      <nav className="crumbs" aria-label={t("位置")}>
        {here ? (
          <>
            <button type="button" onClick={() => ws.navigate(".")}>{rootLabel}</button>
            {segments.slice(0, -1).map((segment) => (
              <Fragment key={segment.path}>
                <Ic name="chev" />
                <button type="button" onClick={() => ws.navigate(segment.path)}>{segment.name}</button>
              </Fragment>
            ))}
            <Ic name="chev" />
            <span className="here">{here.name}</span>
          </>
        ) : <span className="here">{rootLabel}</span>}
        {ws.dir && <span className="crumb-count">{t("{n} 项", { n: ws.entries.length })}</span>}
        {ws.dir && ws.listing && <Spinner />}
      </nav>
      {ws.writable && <div className="ws-tools-r">
        <button
          type="button"
          className="btn btn--icon"
          aria-label={t("新建文件夹")}
          title={t("新建文件夹")}
          disabled={!ws.dir || ws.busy || !ws.online || !ws.writable || !!ws.edit || !!ws.confirm}
          onClick={ws.beginCreate}
        >
          <Ic name="plus" />
        </button>
        <button type="button" className="btn" disabled={ws.copyDisabled || !ws.writable} onClick={() => void ws.copy()}><Ic name="up" />{t("上传…")}</button>
      </div>}
    </div>
    {first && <button type="button" className="ws-tools ws-copy" onClick={() => go("activity")}>
      <span><Ic name={first.upload ? "up" : "down"} size="sm" />{t(copyPhase(first))}</span>
      <b dir="auto">{first.name}</b>
      {percent != null && <>
        <span aria-hidden="true" className={first.state === "running" ? "bar" : "bar is-still"}>
          <i style={{ width: percent + "%" }} />
        </span>
        <span className="mono">{percent}%</span>
      </>}
      <span>{t("进行中")}{ws.tasks.length > 1 && <b className="count">{ws.tasks.length}</b>}<Ic name="chev" size="xs" /></span>
    </button>}
    </>
  );
}
