/* 远程工作区的文件部分：打开共享文件夹、进出目录、选中并读取文本、编辑保存、新建文件夹、重命名、删除。
   每类请求带序号，晚回来的旧结果直接丢掉。没保存的修改不会被悄悄丢掉：
   - 换文件、换目录、断开、离开这一页、关窗口（WorkspaceView 注册的守卫）前先在预览栏问一下；
   - 保存失败不动编辑器，失败原因留在保存按钮上方，修改还在；
   - 对方离线时编辑器只读、不能保存和改动文件，修改留着，重新上线后列一遍目录就能接着保存；
   - 对方那边把正在改的文件删了或改了名，刷新目录时也保留这份修改（保存会按原路径重新建）。 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { canDelete, canWrite, levelLabel } from "../../shell/workspaceAccess";
import { grantDeadline } from "../../shell/timeLeft";
import { useExpired } from "../../ui/useDeadline";
import { useDeviceShare } from "../../shell/remoteShares";
import type { WorkspaceReply } from "./types";
import { checkRemoteCopy, copyFileName } from "./saveCheck";
import { useWorkspaceCopy } from "./useWorkspaceCopy";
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
  fingerprint: string;
  /** 对方此刻是否在局域网里 */
  online: boolean;
  t: Translate;
  toast: (msg: string, opts?: ToastOptions) => void;
}

const FAIL: ToastOptions = { tone: "error", icon: "alert" };

export function useWorkspace({ deviceId, deviceName, fingerprint, online: connected, t, toast }: Options) {
  const share = useDeviceShare(deviceId, connected);
  const permission = useRef<RemoteWorkspaceInfo | null>(null);
  const [grant, setGrant] = useState<(RemoteWorkspaceInfo & { end: number | null }) | null>(null);
  const end = share.phase === "open" && share.grantId === grant?.grant_id ? share.end : grant?.end;
  const expired = useExpired(end);
  const [revokedOnce, latchRevocation] = useState(false);
  const revoked = revokedOnce || expired || !!grant && (share.phase === "locked"
    || (share.phase === "open" && share.grantId !== grant.grant_id)
    || (share.phase === "none" && ["folder", "off"].includes(share.gap)));
  const unavailable = !!grant && connected && share.phase === "none" && !revoked;
  const online = connected && !revoked && !unavailable;
  const writable = online && canWrite(grant?.level);
  const deletable = online && canDelete(grant?.level);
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
  /** 上一次保存失败的原因；再保存、换文件时清掉 */
  const [saveError, setSaveError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState<WsNameEdit | null>(null);
  const [confirm, setConfirm] = useState<WsConfirm | null>(null);

  const writing = useRef(false);
  const mutating = useRef(false);
  const lastDirectory = useRef<RemoteDirectory | null>(null);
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
  const onlineRef = useRef(online);

  const putFile = useCallback((next: RemoteTextFile | null) => { fileRef.current = next; setFile(next); }, []);
  const putDraft = useCallback((next: string) => { draftRef.current = next; setDraft(next); }, []);
  const putSel = useCallback((next: string | null) => { selRef.current = next; setSelPath(next); }, []);
  /** 读 ref 而不是 state：在回调里拿到的总是最新的修改；引用不变，可以放进 effect 依赖 */
  const hasUnsaved = useCallback(() => Boolean(fileRef.current && draftRef.current !== fileRef.current.content), []);

  const guardClose = useCallback(() => hasUnsaved() || writing.current || mutating.current, [hasUnsaved]);

  const resetFile = useCallback(() => {
    fileReq.current += 1;
    putSel(null);
    putFile(null);
    putDraft("");
    setFileError(null);
    setFileLoading(false);
    setSaving(false);
    setSaveError(null);
  }, [putDraft, putFile, putSel]);

  const selectFile = useCallback(async (entry: RemoteEntry) => {
    if (!onlineRef.current) return;
    const id = ++fileReq.current;
    putSel(entry.path);
    putFile(null);
    putDraft("");
    setFileError(null);
    setSaving(false);
    setSaveError(null);
    setConfirm(null);
    if (entry.size > MAX_TEXT_BYTES) {
      setFileLoading(false);
      setFileError("文件超过 256 KiB，暂不支持在这里预览");
      return;
    }
    setFileLoading(true);
    try {
      const result = await invokeCommand<RemoteTextFile>("remote_access_read_file", { deviceId, grantId: permission.current?.grant_id, path: entry.path });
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
    if (!onlineRef.current) return;
    const id = ++dirReq.current;
    setListing(true);
    try {
      const result = await invokeCommand<RemoteDirectory>("remote_access_list_directory", { deviceId, grantId: permission.current?.grant_id, path });
      if (id !== dirReq.current) return;
      const changed = result.path !== pathRef.current;
      // Editing may have started after the user requested a different folder.
      if (changed && (hasUnsaved() || writing.current)) return;
      lastDirectory.current = result;
      pathRef.current = result.path;
      lastListAt.current = Date.now();
      setDir(result);
      if (changed) {
        setEdit(null);
        setConfirm(null);
      }
      // 原型：没选中时默认选第一个文件；同一目录刷新时保留选中和正在编辑的内容。
      // 选中的文件在对方那边没了，但这里还有没保存的修改：也保留，不能悄悄丢掉
      const listed = selRef.current !== null && result.entries.some((entry) => entry.path === selRef.current);
      const keep = !changed && selRef.current !== null && (listed || hasUnsaved() || writing.current);
      if (!keep) {
        resetFile();
        const first = sortEntries(result.entries).find(isPlainFile);
        if (first) void selectFile(first);
      }
    } catch (cause) {
      if (id !== dirReq.current) return;
      if (pathRef.current === null) setFatal(errText(cause));
      else toast(tRef.current(errText(cause)), FAIL);
    } finally {
      if (id === dirReq.current) setListing(false);
    }
  }, [deviceId, hasUnsaved, resetFile, selectFile, toast]);

  useEffect(() => {
    let active = true;
    pathRef.current = null;
    lastDirectory.current = null;
    setFatal(null);
    setDir(null);
    setListing(true);
    resetFile();
    invokeCommand<WorkspaceReply>("remote_access_get_workspace", { deviceId })
      .then((info) => {
        if (!active || !onlineRef.current) return;
        if (info.kind !== "granted" || !info.grant_id) throw new Error("文件夹授权已失效，请重新申请");
        const until = grantDeadline(info);
        if (until === null ? info.lifetime === "hour" : until <= Date.now()) {
          throw new Error("文件夹授权已失效，请重新申请");
        }
        permission.current = info;
        setGrant({ ...info, end: until });
        setRootLabel(info.root_label);
        void openDir(info.current_path);
      })
      .catch((cause) => {
        if (!active || !onlineRef.current) return;
        setListing(false);
        setFatal(errText(cause));
      });
    return () => {
      active = false;
      dirReq.current += 1;
      fileReq.current += 1;
    };
  }, [attempt, deviceId, openDir, resetFile]);

  // A new grant may point at a different directory with identical filenames.
  // Discard cached entries and never reconnect the old tab to that new scope.
  useLayoutEffect(() => {
    if (!revoked) return;
    latchRevocation(true);
    permission.current = null;
    lastDirectory.current = null;
    pathRef.current = null;
    setDir(null);
    setRootLabel("");
    setSaveError(null);
    if (!hasUnsaved()) resetFile();
  }, [revoked, hasUnsaved, resetFile]);

  // 对方重新上线：把当前目录再列一遍，选中的文件和没保存的修改都留着
  useLayoutEffect(() => {
    const was = onlineRef.current;
    onlineRef.current = online;
    if (!online) {
      // Invalidate outstanding responses without resetting the local draft.
      dirReq.current++;
      fileReq.current++;
      setListing(false);
      setFileLoading(false);
      setSaving(false);
      setEdit(null);
      setConfirm(current => current?.kind === "discard" ? current : null);
    } else if (!was) {
      if (pathRef.current === null) setAttempt(n => n + 1);
      else void openDir(pathRef.current);
    }
  }, [online, openDir]);

  // 对方的文件随时会变：窗口重新拿到焦点时把当前目录再列一遍（离线时不去问，免得反复报错）
  useEffect(() => {
    const onFocus = () => {
      if (!onlineRef.current || mutating.current || pathRef.current === null || Date.now() - lastListAt.current < 3000) return;
      void openDir(pathRef.current);
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [openDir]);

  /** 有没保存的修改就先在预览栏问一下；返回 true 表示拦下来了，用户选「放弃修改」后才会 proceed */
  const guard = useCallback((proceed: () => void) => {
    if (writing.current || mutating.current) {
      toast(tRef.current(writing.current ? "正在保存…" : "进行中"), { icon: "info" });
      return true;
    }
    if (hasUnsaved()) {
      setConfirm({ kind: "discard", proceed });
      return true;
    }
    proceed();
    return false;
  }, [hasUnsaved, toast]);

  // 离线时不去问对方（顶上已经说明离线），点了也不会把正在看的文件换掉
  const navigate = useCallback((path: string) => {
    if (!onlineRef.current) return;
    guard(() => { void openDir(path); });
  }, [guard, openDir]);

  const select = useCallback((entry: RemoteEntry) => {
    if (!onlineRef.current || (entry.path === selRef.current && fileRef.current)) return;
    guard(() => {
      dirReq.current++;
      setListing(false);
      void selectFile(entry);
    });
  }, [guard, selectFile]);

  const save = useCallback(async (reviewed?: RemoteTextFile) => {
    const current = fileRef.current;
    const content = draftRef.current;
    if (!current || content === current.content || !onlineRef.current) return;
    if (!canWrite(permission.current?.level) || writing.current || mutating.current) return;
    if (new TextEncoder().encode(content).byteLength > MAX_TEXT_BYTES) {
      setSaveError("单个文本文件编辑上限为 256 KiB");
      return;
    }
    const id = fileReq.current;
    writing.current = true;
    setSaving(true);
    setSaveError(null);
    const compare = (wasMissing: boolean) => checkRemoteCopy(
      current, wasMissing,
      () => invokeCommand<RemoteDirectory>("remote_access_list_directory", { deviceId, grantId: permission.current?.grant_id, path: pathRef.current }),
      () => {
        if (id !== fileReq.current || !onlineRef.current) throw new Error("离线");
        return invokeCommand<RemoteTextFile>("remote_access_read_file", { deviceId, grantId: permission.current?.grant_id, path: current.path });
      },
      reviewed
    );
    try {
      const directory = lastDirectory.current;
      const wasMissing = !!directory && !directory.truncated && !directory.entries.some(entry => entry.path === current.path);
      // Existing files use one compare-and-replace on the target. Its audit
      // records a real conflict, and the draft only leaves this pane on success.
      if (wasMissing) {
        const conflict = await compare(true);
        if (id !== fileReq.current || !onlineRef.current) return;
        if (conflict) { setConfirm({ kind: "conflict", remote: conflict }); return; }
      }
      if (reviewed && reviewed.path !== current.path) throw new Error("文件路径已变，请重新打开");
      const version = await invokeCommand<string>("remote_access_write_file", {
        deviceId, grantId: permission.current?.grant_id, path: current.path, content,
        expectedSha256: wasMissing && !reviewed ? null : (reviewed ?? current).version
      });
      if (id !== fileReq.current) return;
      const latest = fileRef.current ?? current;
      putFile({ ...latest, content, version, size: new TextEncoder().encode(content).byteLength });
      toast(tRef.current("已保存到 {name}", { name: deviceName }));
      if (pathRef.current !== null) void openDir(pathRef.current);
    } catch (cause) {
      // 不刷新编辑器：修改原样留着，失败原因留在保存按钮上方，可以再保存一次
      if (id === fileReq.current && onlineRef.current &&
          ["文件已在对方电脑上更改，请核对后再保存", "目标名称已经存在"].includes(errText(cause))) {
        const remote = await compare(false).catch(() => null);
        if (remote && id === fileReq.current) { setConfirm({ kind: "conflict", remote }); return; }
      }
      if (id === fileReq.current) setSaveError(errText(cause));
    } finally {
      writing.current = false;
      if (id === fileReq.current) setSaving(false);
    }
  }, [deviceId, deviceName, openDir, putFile, toast]);

  /** 改动对方文件的操作：成功后提示并刷新当前目录，失败就提示原因 */
  const mutate = useCallback(async (work: () => Promise<void>, done: string, opts?: ToastOptions) => {
    if (!onlineRef.current) return;
    if (!canWrite(permission.current?.level) || writing.current || mutating.current) return;
    mutating.current = true;
    setBusy(true);
    try {
      await work();
      toast(done, opts);
      if (pathRef.current !== null) await openDir(pathRef.current);
    } catch (cause) {
      toast(tRef.current(errText(cause)), FAIL);
    } finally {
      mutating.current = false;
      setBusy(false);
    }
  }, [openDir, toast]);

  const saveCopy = useCallback(async () => {
    const original = fileRef.current;
    const directory = lastDirectory.current;
    const grantId = permission.current?.grant_id;
    if (!original || !directory || !grantId || !writable || confirm?.kind !== "conflict"
        || confirm.remote.path !== original.path || writing.current || mutating.current) return;
    const path = childPath(directory.path, copyFileName(original.path, directory.entries));
    const content = draftRef.current;
    const id = fileReq.current;
    await mutate(async () => {
      const version = await invokeCommand<string>("remote_access_write_file", {
        deviceId, grantId, path, content, expectedSha256: null
      });
      if (id !== fileReq.current || !onlineRef.current) return;
      putSel(path);
      putFile({ path, version, content, size: new TextEncoder().encode(content).length });
      setSaveError(null);
      setConfirm(null);
    }, tRef.current("已保存到 {name}", { name: deviceName }));
  }, [confirm, deviceId, deviceName, mutate, putFile, putSel, writable]);

  const submitName = useCallback(async (raw: string) => {
    if (!edit || busy || writing.current || mutating.current) return;
    const name = raw.trim();
    if (edit.mode === "rename" && name === edit.entry.name) { setEdit(null); return; }
    if (!validName(name)) { toast(tRef.current("名称不能为空，也不能包含路径分隔符"), FAIL); return; }
    const target = childPath(pathRef.current ?? ".", name);
    if (edit.mode === "create") {
      await mutate(async () => {
        await invokeCommand<void>("remote_access_create_directory", { deviceId, grantId: permission.current?.grant_id, path: target });
        setEdit(null);
      }, tRef.current("已在 {device} 上新建文件夹「{name}」", { device: deviceName, name }));
      return;
    }
    const entry = edit.entry;
    await mutate(async () => {
      await invokeCommand<void>("remote_access_rename", { deviceId, grantId: permission.current?.grant_id, path: entry.path, newPath: target });
      setEdit(null);
      // 改的是正在看的文件：跟着换到新路径，没保存的修改留着
      if (selRef.current === entry.path) {
        putSel(target);
        if (fileRef.current) putFile({ ...fileRef.current, path: target });
      }
    }, tRef.current("已重命名为「{name}」", { name }));
  }, [busy, deviceId, deviceName, edit, mutate, putFile, putSel, toast]);

  const remove = useCallback(async (entry: RemoteEntry) => {
    if (!canDelete(permission.current?.level)) return;
    setConfirm(null);
    await mutate(async () => {
      await invokeCommand<void>("remote_access_delete", { deviceId, grantId: permission.current?.grant_id, path: entry.path, recursive: entry.is_directory });
      if (entryContainsFile(entry, selRef.current)) resetFile();
    }, tRef.current("已从 {device} 上删除「{name}」", { device: deviceName, name: entry.name }), { icon: "trash" });
  }, [deviceId, deviceName, mutate, resetFile]);

  const acceptConfirm = useCallback(() => {
    if (!confirm) return;
    if (confirm.kind === "delete") { void remove(confirm.entry); return; }
    if (confirm.kind === "conflict") {
      setConfirm(null);
      void save(confirm.remote);
      return;
    }
    setConfirm(null);
    putDraft(fileRef.current?.content ?? "");
    confirm.proceed();
  }, [confirm, putDraft, remove, save]);

  const useRemoteCopy = useCallback(() => {
    if (confirm?.kind !== "conflict" || confirm.remote.path !== fileRef.current?.path) return;
    putFile(confirm.remote);
    putDraft(confirm.remote.content);
    setSaveError(null);
    setConfirm(null);
  }, [confirm, putDraft, putFile]);

  const transfer = useWorkspaceCopy({
    deviceId, deviceName, fingerprint, grantId: grant?.grant_id, writable, rootLabel, dir, online, tRef, toast,
    mutating, writing, refresh: openDir, blocked: busy || saving || !!edit || !!confirm || listing,
    dirtyPath: file && draft !== file.content ? file.path : null
  });
  const entries = dir ? sortEntries(dir.entries) : [];
  const listed = entries.find((entry) => entry.path === selPath) ?? null;
  /** 正在改的文件在对方那边已经没有了（被删或改名），只剩这里没保存的修改 */
  const missing = !dir?.truncated && !listed && file !== null && selPath === file.path;
  const selected: RemoteEntry | null = listed ?? (file && selPath === file.path
    ? { name: file.path.split("/").pop() || file.path, path: file.path, is_directory: false, is_symlink: false, size: file.size, modified_at_ms: null }
    : null);
  return {
    rootLabel, lifetime: grant?.lifetime, end,
    grantId: grant?.grant_id,
    terminalAllowed: online && (share.phase === "open" ? share.terminal === true : !!grant?.terminal_enabled),
    writable, deletable, revoked, unavailable,
    level: revoked ? "未授权" : grant && online ? levelLabel[grant.level] : "只读",
    fatal,
    retry: () => { if (onlineRef.current) setAttempt(n => n + 1); },
    dir,
    entries,
    path: dir?.path ?? ".",
    listing,
    online,
    selected,
    missing: !revoked && missing,
    file,
    draft,
    setDraft: putDraft,
    dirty: Boolean(file && draft !== file.content),
    fileLoading,
    fileError,
    saving,
    saveError,
    busy: busy || saving,
    ...transfer,
    guardClose,
    edit,
    beginCreate: () => writable && setEdit({ mode: "create" }),
    beginRename: (entry: RemoteEntry) => writable && setEdit({ mode: "rename", entry }),
    cancelEdit: () => setEdit(null),
    submitName,
    confirm,
    askDelete: (entry: RemoteEntry) => deletable && setConfirm({ kind: "delete", entry }),
    cancelConfirm: () => setConfirm(null),
    acceptConfirm,
    useRemoteCopy, saveCopy,
    navigate,
    select,
    save,
    guard,
    hasUnsaved
  };
}

export type Workspace = ReturnType<typeof useWorkspace>;
