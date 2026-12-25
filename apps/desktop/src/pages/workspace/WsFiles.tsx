/* 文件列表：照原型 wsPage() 的 .ws-files / .ws-head / .ws-row。
   点文件夹进去，点文件选中；新建文件夹和重命名都在行里就地改名字（回车确认、Esc 取消）。 */
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { Spinner, Thumb } from "../../ui/icons";
import { cx } from "../../ui/lattice";
import { fmt } from "../../shell/model";
import type { Workspace } from "./useWorkspace";
import type { RemoteEntry, Translate } from "./types";
import { isPlainFile, kindOf, stamp } from "./utils";

const FolderGlyph = () => (
  <svg className="fic" viewBox="0 0 24 20" aria-hidden="true"><use href="#art-folder" /></svg>
);

/** 行里的名字输入框要能在窄栏里缩，.input--text 本身是固定 200px */
const NAME_INPUT = { minWidth: 0, flex: "1 1 auto" } as const;

export function WsFiles({ ws, t, onContext }: {
  ws: Workspace;
  t: Translate;
  onContext: (event: MouseEvent, entry: RemoteEntry) => void;
}) {
  const open = (entry: RemoteEntry) => {
    if (entry.is_directory) ws.navigate(entry.path);
    else ws.select(entry);
  };
  const renaming = ws.edit?.mode === "rename" ? ws.edit.entry.path : null;

  return (
    <div className="ws-files" role="list">
      <div className="ws-head" aria-hidden="true">
        <span>{t("名称")}</span><span>{t("修改时间")}</span><span>{t("大小")}</span><span>{t("种类")}</span>
      </div>
      {ws.edit?.mode === "create" && (
        <NameRow entry={null} busy={ws.busy} t={t} onSubmit={ws.submitName} onCancel={ws.cancelEdit} />
      )}
      {ws.entries.map((entry) => (entry.path === renaming
        ? <NameRow key={entry.path} entry={entry} busy={ws.busy} t={t} onSubmit={ws.submitName} onCancel={ws.cancelEdit} />
        : (
          <button
            key={entry.path}
            type="button"
            className={cx("ws-row", ws.selected?.path === entry.path && "is-sel")}
            disabled={ws.busy || !ws.online || (!entry.is_directory && !isPlainFile(entry))}
            title={entry.is_symlink ? t("符号链接暂不支持打开") : undefined}
            onClick={() => open(entry)}
            onContextMenu={(event) => onContext(event, entry)}
          >
            <span className="nm">{entry.is_directory ? <FolderGlyph /> : <Thumb name={entry.name} />}<b>{entry.name}</b></span>
            <span>{stamp(entry.modified_at_ms, t)}</span>
            <span>{entry.is_directory ? "—" : fmt(entry.size)}</span>
            <span>{kindOf(entry, t)}</span>
          </button>
        )))}
      {!ws.dir && ws.listing && <div className="resolved"><Spinner />{t("正在读取…")}</div>}
      {ws.dir && !ws.entries.length && !ws.edit && <div className="resolved">{t("这个文件夹是空的")}</div>}
      {ws.dir?.truncated && <div className="resolved">{t("这个文件夹里东西太多，只显示前 4000 项")}</div>}
    </div>
  );
}

/** 就地改名字的一行：entry 为 null 时是新建文件夹 */
function NameRow({ entry, busy, t, onSubmit, onCancel }: {
  entry: RemoteEntry | null;
  busy: boolean;
  t: Translate;
  onSubmit: (name: string) => Promise<void>;
  onCancel: () => void;
}) {
  const initial = entry?.name ?? t("未命名文件夹");
  const [value, setValue] = useState(initial);
  const ref = useRef<HTMLInputElement>(null);
  const sent = useRef(false);
  const fileRename = Boolean(entry && !entry.is_directory);

  useEffect(() => {
    const input = ref.current;
    if (!input) return;
    input.focus();
    // 和访达一样，重命名文件时先选中扩展名前面的部分
    const dot = fileRename ? input.value.lastIndexOf(".") : -1;
    input.setSelectionRange(0, dot > 0 ? dot : input.value.length);
  }, [fileRename]);

  // 提交失败后输入框重新可用，把焦点还给它
  useEffect(() => {
    if (!busy) ref.current?.focus();
  }, [busy]);

  const commit = () => {
    if (sent.current) return;
    sent.current = true;
    void onSubmit(value).finally(() => { sent.current = false; });
  };

  const isDir = !entry || entry.is_directory;
  return (
    <div className="ws-row is-sel">
      <span className="nm">
        {isDir ? <FolderGlyph /> : <Thumb name={entry.name} />}
        <input
          ref={ref}
          className="input input--text"
          style={NAME_INPUT}
          value={value}
          disabled={busy}
          maxLength={255}
          spellCheck={false}
          aria-label={entry ? t("「{name}」的新名称", { name: entry.name }) : t("新文件夹的名称")}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); commit(); }
            if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onCancel(); }
          }}
          onBlur={() => {
            if (sent.current) return;
            if (value.trim() === initial) onCancel();
            else commit();
          }}
        />
      </span>
      <span>{entry ? stamp(entry.modified_at_ms, t) : ""}</span>
      <span>{entry && !entry.is_directory ? fmt(entry.size) : "—"}</span>
      <span>{entry ? kindOf(entry, t) : t("文件夹")}</span>
    </div>
  );
}
