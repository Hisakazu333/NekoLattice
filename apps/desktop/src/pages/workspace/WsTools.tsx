/* 位置栏和右侧按钮：照原型 wsPage() 的 .ws-tools / .crumbs。
   传输期间，位置栏原地显示文件名、已完成的字节进度和取消操作。 */
import { Fragment } from "react";
import { Ic, Spinner } from "../../ui/icons";
import type { Workspace } from "./useWorkspace";
import type { Translate } from "./types";
import { segmentsOf } from "./utils";
import { copyPercent } from "./copy";

export function WsTools({ ws, rootLabel, t }: { ws: Workspace; rootLabel: string; t: Translate }) {
  const progress = ws.copying;
  if (progress) {
    const percent = copyPercent(progress);
    const phase = progress.cancelling ? t("正在取消…") : progress.phase === "pick"
      ? t(progress.upload ? "选择要上传的文件" : "选择下载位置")
      : progress.phase === "verify" || progress.phase === "publish" ? t("正在校验…")
      : t(progress.upload ? "正在上传…" : "正在下载…");
    return (
      <div className="ws-tools ws-copy">
        <span role="status"><Spinner />{phase}</span>
        <b title={progress.name}>{progress.name}</b>
        {percent !== null && <>
          <div className="bar" role="progressbar" aria-label={phase} aria-valuenow={percent}>
            <i style={{ width: percent + "%" }} />
          </div>
          <span className="mono">{percent}%</span>
        </>}
        {progress.phase !== "pick" && progress.phase !== "publish" &&
          <button type="button" className="btn" disabled={progress.cancelling} onClick={() => void ws.cancelCopy()}>{t("取消")}</button>}
      </div>
    );
  }
  const segments = segmentsOf(ws.path);
  const here = segments[segments.length - 1];
  return (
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
  );
}
