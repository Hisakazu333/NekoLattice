/* 右侧预览栏：照原型 wsPage() 的 .ws-preview。
   UTF-8 文本（256 KiB 以内）直接在 .pv-art 的位置编辑，⌘S 或「保存」写回对方；保存失败的原因留在按钮上方，
   对方离线时编辑器只读（修改还在），对方那边文件没了时说明保存会重新建；
   下载到本机前先让用户选位置；删除会真的删掉，不进废纸篓，所以先在这里确认。 */
import type { CSSProperties } from "react";
import { Ic, Spinner, Thumb } from "../../ui/icons";
import { fmt } from "../../shell/model";
import type { Workspace } from "./useWorkspace";
import type { Translate } from "./types";
import { entryContainsFile, kindOf, segmentsOf, stamp } from "./utils";

/** 编辑框沿用 .input 的底色和等宽字，尺寸按预览栏放开 */
const EDITOR: CSSProperties = {
  width: "100%",
  height: "auto",
  minHeight: 200,
  flex: "1 0 200px",
  padding: "10px 12px",
  lineHeight: 1.6,
  textAlign: "left",
  resize: "vertical"
};

interface Props {
  ws: Workspace;
  deviceName: string;
  rootLabel: string;
  t: Translate;
}

export function WsPreview({ ws, deviceName, rootLabel, t }: Props) {
  const sel = ws.selected;
  if (!sel) {
    return (
      <aside className="ws-preview">
        {ws.confirm && <ConfirmBlock {...{ ws, deviceName, rootLabel, t }} />}
        {ws.dir && !ws.confirm && <p className="pv-note">{t("选一个文件查看详情")}</p>}
      </aside>
    );
  }
  const where = [deviceName, rootLabel, ...segmentsOf(ws.path).map((segment) => segment.name)].join(" › ");
  return (
    <aside className="ws-preview" aria-label={t("所选文件")}>
      {ws.confirm && <ConfirmBlock {...{ ws, deviceName, rootLabel, t }} />}
      <div>
        <div className="pv-name">{sel.name}</div>
        <div className="pv-meta">
          {kindOf(sel, t)} · {fmt(ws.file?.size ?? sel.size)}{ws.dirty ? ` · ${t("未保存")}` : ""}
        </div>
      </div>
      {ws.file ? (
        <textarea
          className="input"
          style={EDITOR}
          value={ws.draft}
          readOnly={!ws.online || !ws.writable || !!ws.confirm || (ws.busy && !ws.saving)}
          spellCheck={false}
          aria-label={t(ws.writable ? "编辑「{name}」" : "查看「{name}」", { name: sel.name })}
          onChange={(event) => ws.setDraft(event.target.value)}
          onKeyDown={(event) => {
            if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
              event.preventDefault();
              if (ws.writable && !ws.busy && !ws.confirm && !event.nativeEvent.isComposing) void ws.save();
            }
          }}
        />
      ) : <div className="pv-art"><Thumb name={sel.name} /></div>}
      {ws.fileLoading && <p className="pv-note"><Spinner /> {t("正在读取…")}</p>}
      {ws.fileError && <p className="note">{t(ws.fileError)}</p>}
      {ws.missing && ws.dirty && (
        <p className="note note--warn">{t("{device} 上已经没有这个文件了。保存会按原来的位置重新建一个。", { device: deviceName })}</p>
      )}
      {ws.saveError && (
        <p className="note note--warn" role="alert"><b>{t("没能保存")}</b>{" · "}{t(ws.saveError)}{" · "}{t("修改还在，可以再保存一次")}</p>
      )}
      {!ws.revoked && <>
        <div className="pv-actions">
          {ws.file && ws.writable && (ws.dirty || ws.saving) && (
            <button type="button" className="btn btn--primary" disabled={!ws.dirty || ws.busy || !ws.online || !!ws.confirm} onClick={() => void ws.save()}>
              {ws.saving ? t("正在保存…") : ws.saveError ? t("再保存一次") : t("保存")}
            </button>
          )}
          <button type="button" className={ws.dirty ? "btn" : "btn btn--primary"}
            disabled={!ws.downloadAllowed(sel)} title={ws.dirty ? t("先保存修改，再下载") : undefined}
            onClick={() => void ws.copy(sel)}>
            <Ic name="down" />{t("下载到这台电脑")}
          </button>
          {ws.writable && <div className="pv-row">
            <button type="button" className="btn" disabled={ws.busy || !ws.writable || ws.missing || !!ws.confirm} onClick={() => ws.beginRename(sel)}>{t("重命名")}</button>
            {ws.deletable && <button type="button" className="btn btn--danger" disabled={ws.busy || ws.missing || !!ws.confirm} onClick={() => ws.askDelete(sel)}>{t("删除…")}</button>}
          </div>}
        </div>
        <details className="pv-details">
          <summary>{t("详细信息")}</summary>
          <dl className="kv">
            <dt>{t("位置")}</dt><dd>{where}</dd>
            <dt>{t("修改")}</dt><dd>{stamp(sel.modified_at_ms, t)}</dd>
            <dt>{t("权限")}</dt><dd>{t(ws.level)}</dd>
          </dl>
        </details>
      </>}
    </aside>
  );
}

/** 预览栏最上面的确认：删除（不能撤销），或者有没保存的修改时先问一下 */
function ConfirmBlock({ ws, deviceName, t }: Props) {
  const confirm = ws.confirm;
  if (!confirm) return null;
  if (confirm.kind === "conflict") {
    return (
      <div className="pv-actions" role="alertdialog" aria-label={t("有冲突")}
        onKeyDown={event => {
          if (event.key === "Escape") { event.stopPropagation(); if (!ws.busy) ws.cancelConfirm(); }
        }}>
        <p className="note note--warn">{t("对方已修改文件。请核对后再保存。")}</p>
        <details>
          <summary>{t("查看对方版本")}</summary>
          <pre className="remote-copy">{confirm.remote.content}</pre>
        </details>
        <button type="button" className="btn" autoFocus disabled={ws.busy} onClick={ws.cancelConfirm}>{t("继续编辑")}</button>
        <button type="button" className="btn btn--primary" disabled={!ws.writable || ws.busy}
          onClick={() => void ws.saveCopy()}>{t("另存为副本")}</button>
        <button type="button" className="btn btn--danger" disabled={ws.busy} onClick={ws.useRemoteCopy}>{t("放弃修改，采用对方版本")}</button>
        <button type="button" className="btn btn--danger" disabled={!ws.writable || ws.busy} onClick={ws.acceptConfirm}>{t("覆盖对方版本")}</button>
      </div>
    );
  }
  const isDelete = confirm.kind === "delete";
  const losesDraft = isDelete && ws.dirty && entryContainsFile(confirm.entry, ws.file?.path ?? null);
  return (
    <div
      className="pv-actions"
      role="alertdialog"
      aria-label={isDelete ? t("确认删除") : t("放弃修改")}
      onKeyDown={(event) => {
        if (event.key === "Escape") { event.stopPropagation(); if (!ws.busy) ws.cancelConfirm(); }
      }}
    >
      {isDelete ? (
        <p className="note note--warn">
          <b>{t("确定删除「{name}」？", { name: confirm.entry.name })}</b>
          {" · "}
          {confirm.entry.is_directory
            ? t("会连同里面的全部内容从 {device} 上直接删除，不能撤销", { device: deviceName })
            : t("会从 {device} 上直接删除，不能撤销", { device: deviceName })}
          {losesDraft ? ` · ${t("没保存的修改也会丢掉")}` : ""}
        </p>
      ) : (
        <p className="note note--warn">
          <b>{t("「{name}」还没保存", { name: ws.selected?.name ?? "" })}</b>
          {" · "}
          {t("继续会丢掉这些修改")}
        </p>
      )}
      <div className="confirm-actions">
        <button type="button" className="btn" autoFocus onClick={ws.cancelConfirm}>
          {isDelete ? t("取消") : t("继续编辑")}
        </button>
        <button
          type="button"
          className={isDelete ? "btn btn--danger-solid" : "btn btn--danger"}
          disabled={ws.busy || (isDelete && !ws.deletable)}
          onClick={ws.acceptConfirm}
        >
          {isDelete ? t("删除") : t("放弃修改")}
        </button>
      </div>
    </div>
  );
}
