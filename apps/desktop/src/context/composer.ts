import { useRef, useState } from "react";
import type { Translate } from "../i18n";
import { invokeCommand } from "../tauri";
import type { ManualBundleCreateDto, TransferPlanDto, TransferScanProgressDto } from "../types";
import { errorMessage, lastPathSegment, uniquePaths } from "./helpers";
import { hasDraft, newDraft, type DraftSeed, type SendDraft } from "./sendDraft";

export type PickKind = "files" | "folders";

/** One editable draft. Paths, clipboard text and codes stay in memory until explicit submission. */
export function useComposerDomain(t: Translate, setError: (message: string | null) => void) {
  const [draft, setDraft] = useState<SendDraft | null>(null);
  const current = useRef<SendDraft | null>(null);
  // A failed send can return while a second draft is being edited. Never overwrite either.
  const waiting = useRef<SendDraft[]>([]);
  const [waitingCount, setWaitingCount] = useState(0);
  const [visible, setVisible] = useState(false);
  const [replacement, setReplacement] = useState<SendDraft | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [plan, setPlan] = useState<TransferPlanDto | null>(null);
  const [scanStatus, setScanStatus] = useState<TransferScanProgressDto | null>(null);
  const [scanning, setScanning] = useState(false);
  const [picking, setPicking] = useState(false);
  const scanSeq = useRef(0);
  const locked = useRef(false);

  function update(value: SendDraft | null) {
    current.current = value;
    setDraft(value);
  }

  function patch(fields: Partial<Omit<SendDraft, "paths">>) {
    if (current.current) update({ ...current.current, ...fields });
  }

  async function scan(paths: string[]) {
    const id = ++scanSeq.current;
    setPlan(null);
    setScanStatus(null);
    setProblem(null);
    setScanning(paths.length > 0);
    if (!paths.length) return;
    try {
      const next = await invokeCommand<TransferPlanDto>("create_transfer_plan", { paths });
      if (id === scanSeq.current) setPlan(next);
    } catch (cause) {
      if (id === scanSeq.current) setProblem(errorMessage(cause));
    } finally {
      if (id === scanSeq.current) {
        setScanning(false);
        setScanStatus(null);
      }
    }
  }

  function replace(next: SendDraft | null) {
    update(next);
    setReplacement(null);
    setVisible(!!next);
    void scan(next?.paths ?? []);
  }

  function open(seed?: DraftSeed) {
    if (current.current && hasDraft(current.current)) {
      setVisible(true);
      // Never silently merge a new selection, clipboard or destination with a saved draft.
      if (seed) setReplacement(newDraft(seed));
    } else {
      replace(newDraft(seed));
    }
  }

  function minimize() {
    if (current.current && hasDraft(current.current)) setVisible(false);
    else discard();
  }

  function setPaths(paths: string[]) {
    if (!current.current) return;
    const next = uniquePaths(paths);
    const bundleNames = Object.fromEntries(Object.entries(current.current.bundleNames).filter(([path]) => next.includes(path)));
    update({ ...current.current, paths: next, bundleNames });
    void scan(next);
  }

  function append(paths: string[]) {
    if (!paths.length || locked.current) return;
    if (current.current && visible && !replacement) setPaths([...current.current.paths, ...paths]);
    else open({ paths });
  }

  function appendBundle(item: ManualBundleCreateDto) {
    if (!current.current) return;
    const names = { ...current.current.bundleNames, [item.staging_path]: item.display_name };
    patch({ bundle: null, bundleNames: names });
    append([item.staging_path]);
  }

  async function native<T>(action: () => Promise<T>): Promise<T | null> {
    if (locked.current) return null;
    locked.current = true;
    setPicking(true);
    setProblem(null);
    try {
      return await action();
    } catch (cause) {
      if (current.current && visible) setProblem(errorMessage(cause));
      else setError(errorMessage(cause));
      return null;
    } finally {
      locked.current = false;
      setPicking(false);
    }
  }

  async function pick(kind: PickKind, seed?: DraftSeed) {
    const paths = await native(() => kind === "files"
      ? invokeCommand<string[]>("select_send_files", { title: t("选择要发送的文件") })
      : invokeCommand<string[]>("select_send_folders", { title: t("选择要发送的文件夹") }));
    if (!paths?.length) return;
    if (seed) open({ ...seed, paths });
    else append(paths);
  }

  async function chooseManualBundleSourceDir() {
    const folder = await native(() =>
      invokeCommand<string | null>("select_manual_bundle_source_dir", { title: t("选择资料包来源目录") }));
    if (folder) setBundleSource([folder]);
  }

  function setBundleSource(paths: string[]) {
    const fields = current.current?.bundle;
    if (!fields || locked.current) return;
    if (paths.length !== 1 || !paths[0]) {
      setProblem(t("请拖入一个文件夹"));
      return;
    }
    const [folder] = paths;
    setProblem(null);
    const automatic = !fields.name.trim() || fields.name === lastPathSegment(fields.folder);
    patch({ bundle: { ...fields, folder, name: automatic ? lastPathSegment(folder) : fields.name } });
  }

  async function createManualBundleForSend() {
    const fields = current.current?.bundle;
    if (!fields?.folder) return null;
    return native(() => invokeCommand<ManualBundleCreateDto>("create_manual_bundle", {
      request: {
        source_path: fields.folder,
        bundle_type: fields.type,
        display_name: fields.name.trim() || lastPathSegment(fields.folder),
        source_app: fields.sourceApp.trim() || "NekoLattice"
      }
    }));
  }

  function restore(previous: SendDraft) {
    if (current.current) {
      waiting.current.push(previous);
      setWaitingCount(waiting.current.length);
    } else {
      replace(previous);
      setVisible(false);
    }
  }

  function nextDraft() {
    const next = waiting.current.shift();
    if (!next) return;
    if (current.current && hasDraft(current.current)) waiting.current.push(current.current);
    replace(next);
    setWaitingCount(waiting.current.length);
  }

  function discard() {
    replace(waiting.current.shift() ?? null);
    setWaitingCount(waiting.current.length);
    setVisible(false);
  }

  return {
    draft, visible, replacement, problem, plan, scanStatus, scanning, picking,
    setScanStatus, open, minimize, patch, setPaths, append, appendBundle, pick, restore,
    retry: () => void scan(current.current?.paths ?? []),
    keep: () => setReplacement(null),
    replaceDraft: () => replace(replacement),
    discard, waitingCount, nextDraft,
    setBundleSource, chooseManualBundleSourceDir, createManualBundleForSend
  };
}
