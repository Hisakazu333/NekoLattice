/* 远程工作区的文件部分：打开共享文件夹、进出目录、选中并读取文本、编辑保存、新建文件夹、重命名、删除。
   每类请求带序号，晚回来的旧结果直接丢掉；有没保存的修改时，换文件、换目录、断开前先在预览栏问一下。 */
import { useCallback, useEffect, useRef, useState } from "react";
import { invokeCommand } from "../../tauri";
import type { ToastOptions } from "../../shell/nav";
import type {
  RemoteDirectory, RemoteEntry, RemoteTextFile, RemoteWorkspaceInfo, Translate, WsConfirm, WsNameEdit
} from "./types";
import {
  MAX_TEXT_BYTES, childPath, entryContainsFile, errText, isPlainFile, sortEntries, validName
} from "./utils";

interface Options {
  deviceId: string;
  deviceName: string;
  t: Translate;
  toast: (msg: string, opts?: ToastOptions) => void;
}

const FAIL: ToastOptions = { tone: "error", icon: "alert" };

export function useWorkspace({ deviceId, deviceName, t, toast }: Options) {
  const [rootLabel, setRootLabel] = useState("");
  const [fatal, setFatal] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [dir, setDir] = useState<RemoteDirectory | null>(null);
  const [listing, setListing] = useState(true);
  const [selPath, setSelPath] = useState<string | null>(null);
  const [file, setFile] = useState<RemoteTextFile | null>(null);
  const [draft, setDraft] = useState("");
  const [fileLoading, setFileLoading] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState<WsNameEdit | null>(null);
  const [confirm, setConfirm] = useState<WsConfirm | null>(null);

  const dirReq = useRef(0);
  const fileReq = useRef(0);
  /** 当前目录；还没列出过任何目录时是 null */
  const pathRef = useRef<string | null>(null);
  const selRef = useRef<string | null>(null);
  const fileRef = useRef<RemoteTextFile | null>(null);
  const draftRef = useRef("");
  const lastListAt = useRef(0);
  const tRef = useRef(t);
  useEffect(() => { tRef.current = t; }, [t]);

  const putFile = useCallback((next: RemoteTextFile | null) => { fileRef.current = next; setFile(next); }, []);
  const putDraft = useCallback((next: string) => { draftRef.current = next; setDraft(next); }, []);
  const putSel = useCallback((next: string | null) => { selRef.current = next; setSelPath(next); }, []);

  const resetFile = useCallback(() => {
    fileReq.current += 1;
    putSel(null);
    putFile(null);
    putDraft("");
    setFileError(null);
    setFileLoading(false);
    setSaving(false);
  }, [putDraft, putFile, putSel]);

  const selectFile = useCallback(async (entry: RemoteEntry) => {
    const id = ++fileReq.current;
    putSel(entry.path);
    putFile(null);
    putDraft("");
    setFileError(null);
    setSaving(false);
    setConfirm(null);
    if (entry.size > MAX_TEXT_BYTES) {
      setFileLoading(false);
      setFileError(tRef.current("文件超过 256 KiB，暂不支持在这里预览"));
      return;
    }
    setFileLoading(true);
    try {
      const result = await invokeCommand<RemoteTextFile>("remote_access_read_file", { deviceId, path: entry.path });
      if (id !== fileReq.current) return;
      putFile(result);
      putDraft(result.content);
    } catch (cause) {
      if (id === fileReq.current) setFileError(errText(cause));
    } finally {
      if (id === fileReq.current) setFileLoading(false);
    }
  }, [deviceId, putDraft, putFile, putSel]);

  const openDir = useCallback(async (path: string) => {
    const id = ++dirReq.current;
    setListing(true);
    try {
      const result = await invokeCommand<RemoteDirectory>("remote_access_list_directory", { deviceId, path });
      if (id !== dirReq.current) return;
      const changed = result.path !== pathRef.current;
      pathRef.current = result.path;
      lastListAt.current = Date.now();
      setDir(result);
      if (changed) {
        setEdit(null);
        setConfirm(null);
      }
      // 原型：没选中时默认选第一个文件；同一目录刷新时保留选中和正在编辑的内容
      const keep = !changed && selRef.current !== null && result.entries.some((entry) => entry.path === selRef.current);
      if (!keep) {
        resetFile();
        const first = sortEntries(result.entries).find(isPlainFile);
        if (first) void selectFile(first);
      }
    } catch (cause) {
      if (id !== dirReq.current) return;
      if (pathRef.current === null) setFatal(errText(cause));
      else toast(errText(cause), FAIL);
    } finally {
      if (id === dirReq.current) setListing(false);
    }
  }, [deviceId, resetFile, selectFile, toast]);

  useEffect(() => {
    let active = true;
    pathRef.current = null;
    setFatal(null);
    setDir(null);
    setListing(true);
    resetFile();
    invokeCommand<RemoteWorkspaceInfo>("remote_access_get_workspace", { deviceId })
      .then((info) => {
        if (!active) return;
        setRootLabel(info.root_label);
        void openDir(info.current_path);
      })
      .catch((cause) => {
        if (!active) return;
        setListing(false);
        setFatal(errText(cause));
      });
    return () => {
      active = false;
      dirReq.current += 1;
      fileReq.current += 1;
    };
  }, [attempt, deviceId, openDir, resetFile]);

  // 对方的文件随时会变：窗口重新拿到焦点时把当前目录再列一遍
  useEffect(() => {
    const onFocus = () => {
      if (pathRef.current === null || Date.now() - lastListAt.current < 3000) return;
      void openDir(pathRef.current);
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [openDir]);

  const guard = useCallback((proceed: () => void) => {
    const current = fileRef.current;
    if (current && draftRef.current !== current.content) {
      setConfirm({ kind: "discard", proceed });
      return;
    }
    proceed();
  }, []);

  const navigate = useCallback((path: string) => {
    guard(() => { void openDir(path); });
  }, [guard, openDir]);

  const select = useCallback((entry: RemoteEntry) => {
    if (entry.path === selRef.current && fileRef.current) return;
    guard(() => { void selectFile(entry); });
  }, [guard, selectFile]);

  const save = useCallback(async () => {
    const current = fileRef.current;
    const content = draftRef.current;
    if (!current || content === current.content) return;
    const id = fileReq.current;
    setSaving(true);
    try {
      await invokeCommand<void>("remote_access_write_file", { deviceId, path: current.path, content });
      if (id !== fileReq.current) return;
      const latest = fileRef.current ?? current;
      putFile({ ...latest, content, size: new TextEncoder().encode(content).byteLength });
      toast(tRef.current("已保存到 {name}", { name: deviceName }));
      if (pathRef.current !== null) void openDir(pathRef.current);
    } catch (cause) {
      if (id === fileReq.current) toast(errText(cause), FAIL);
    } finally {
      if (id === fileReq.current) setSaving(false);
    }
  }, [deviceId, deviceName, openDir, putFile, toast]);

  /** 改动对方文件的操作：成功后提示并刷新当前目录，失败就提示原因 */
  const mutate = useCallback(async (work: () => Promise<void>, done: string, opts?: ToastOptions) => {
    setBusy(true);
    try {
      await work();
      toast(done, opts);
      if (pathRef.current !== null) await openDir(pathRef.current);
    } catch (cause) {
      toast(errText(cause), FAIL);
    } finally {
      setBusy(false);
    }
  }, [openDir, toast]);

  const submitName = useCallback(async (raw: string) => {
    if (!edit || busy) return;
    const name = raw.trim();
    if (edit.mode === "rename" && name === edit.entry.name) { setEdit(null); return; }
    if (!validName(name)) { toast(tRef.current("名称不能为空，也不能包含路径分隔符"), FAIL); return; }
    const target = childPath(pathRef.current ?? ".", name);
    if (edit.mode === "create") {
      await mutate(async () => {
        await invokeCommand<void>("remote_access_create_directory", { deviceId, path: target });
        setEdit(null);
      }, tRef.current("已在 {device} 上新建文件夹「{name}」", { device: deviceName, name }));
      return;
    }
    const entry = edit.entry;
    await mutate(async () => {
      await invokeCommand<void>("remote_access_rename", { deviceId, path: entry.path, newPath: target });
      setEdit(null);
      // 改的是正在看的文件：跟着换到新路径，没保存的修改留着
      if (selRef.current === entry.path) {
        putSel(target);
        if (fileRef.current) putFile({ ...fileRef.current, path: target });
      }
    }, tRef.current("已重命名为「{name}」", { name }));
  }, [busy, deviceId, deviceName, edit, mutate, putFile, putSel, toast]);

  const remove = useCallback(async (entry: RemoteEntry) => {
    setConfirm(null);
    await mutate(async () => {
      await invokeCommand<void>("remote_access_delete", { deviceId, path: entry.path, recursive: entry.is_directory });
      if (entryContainsFile(entry, selRef.current)) resetFile();
    }, tRef.current("已从 {device} 上删除「{name}」", { device: deviceName, name: entry.name }), { icon: "trash" });
  }, [deviceId, deviceName, mutate, resetFile]);

  const acceptConfirm = useCallback(() => {
    if (!confirm) return;
    if (confirm.kind === "delete") { void remove(confirm.entry); return; }
    setConfirm(null);
    putDraft(fileRef.current?.content ?? "");
    confirm.proceed();
  }, [confirm, putDraft, remove]);

  const entries = dir ? sortEntries(dir.entries) : [];
  return {
    rootLabel,
    fatal,
    retry: () => setAttempt((n) => n + 1),
    dir,
    entries,
    path: dir?.path ?? ".",
    listing,
    selected: entries.find((entry) => entry.path === selPath) ?? null,
    file,
    draft,
    setDraft: putDraft,
    dirty: Boolean(file && draft !== file.content),
    fileLoading,
    fileError,
    saving,
    busy,
    edit,
    beginCreate: () => setEdit({ mode: "create" }),
    beginRename: (entry: RemoteEntry) => setEdit({ mode: "rename", entry }),
    cancelEdit: () => setEdit(null),
    submitName,
    confirm,
    askDelete: (entry: RemoteEntry) => setConfirm({ kind: "delete", entry }),
    cancelConfirm: () => setConfirm(null),
    acceptConfirm,
    navigate,
    select,
    save,
    guard
  };
}

export type Workspace = ReturnType<typeof useWorkspace>;
