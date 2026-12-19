/* 位置栏和右侧按钮：照原型 wsPage() 的 .ws-tools / .crumbs。
   新建文件夹接真实命令；上传没有对应的宿主命令，按原型「规划中」的写法禁用。 */
import { Fragment } from "react";
import { Ic, Spinner } from "../../ui/icons";
import type { Workspace } from "./useWorkspace";
import type { Translate } from "./types";
import { segmentsOf } from "./utils";

export function WsTools({ ws, rootLabel, t }: { ws: Workspace; rootLabel: string; t: Translate }) {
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
      <div className="ws-tools-r">
        <button
          type="button"
          className="btn btn--icon"
          aria-label={t("新建文件夹")}
          title={t("新建文件夹")}
          disabled={!ws.dir || ws.busy || !ws.online || ws.edit?.mode === "create"}
          onClick={ws.beginCreate}
        >
          <Ic name="plus" />
        </button>
        <button type="button" className="btn" disabled title={t("规划中")}><Ic name="up" />{t("上传…")}</button>
      </div>
    </div>
  );
}
