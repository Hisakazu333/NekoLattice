import { useRef, useState } from "react";
import { invokeCommand } from "../tauri";
import { keepIfEqual, errorMessage, type BusyMode } from "./helpers";
import { bundleImportStrategyLabel, markBundleDeleted, markBundleImportFailed, rollbackFailureLabel } from "../bundleState";
import type { Translate } from "../i18n";
import type { ReceivedBundleDto, ReceiveReportDto } from "../types";

interface InboxDeps {
  setBusy: (mode: BusyMode | null) => void;
  setError: (message: string | null) => void;
  setToast: (message: string | null) => void;
  setReceiveReport: (updater: (current: ReceiveReportDto | null) => ReceiveReportDto | null) => void;
  t: Translate;
}

export function useInboxDomain(deps: InboxDeps) {
  const { setBusy, setError, setToast, setReceiveReport, t } = deps;
  const [stagedBundles, setStagedBundles] = useState<ReceivedBundleDto[]>([]);

  // A slow list requested before the last mutation must not bring a stale action back.
  const revision = useRef(0);
  const rollingBack = useRef(false);

  async function refreshStagedBundles() {
    const request = ++revision.current;
    const bundles = await invokeCommand<ReceivedBundleDto[]>("list_staged_bundles");
    if (request === revision.current) setStagedBundles(current => keepIfEqual(current, bundles));
  }

  async function importCurrentStagedBundle(bundle: ReceivedBundleDto, conflictStrategy = "reject") {
    setBusy("bundle-import");
    setError(null);
    try {
      const imported = await invokeCommand<ReceivedBundleDto>("import_staged_bundle", {
        request: {
          bundle_id: bundle.bundle_id,
          conflict_strategy: conflictStrategy
        }
      });
      ++revision.current;
      setStagedBundles((current) => current.map((item) => (item.bundle_id === imported.bundle_id ? imported : item)));
      setReceiveReport((current) => {
        if (!current?.bundle || current.bundle.bundle_id !== bundle.bundle_id) return current;
        return { ...current, bundle: imported };
      });
      setToast([
        t("已导入：{name}", { name: imported.display_name }),
        imported.import_skipped_file_count > 0 ? t("跳过 {n} 个冲突", { n: imported.import_skipped_file_count }) : "",
        imported.imported_with_strategy ? t(bundleImportStrategyLabel(imported.imported_with_strategy)) : ""
      ].filter(Boolean).join(" · "));
    } catch (nextError) {
      ++revision.current;
      setStagedBundles((current) =>
        current.map((item) => (item.bundle_id === bundle.bundle_id ? markBundleImportFailed(item) : item))
      );
      setReceiveReport((current) => {
        if (!current?.bundle || current.bundle.bundle_id !== bundle.bundle_id) return current;
        return { ...current, bundle: markBundleImportFailed(current.bundle) };
      });
      setError(errorMessage(nextError));
    } finally {
      setBusy(null);
    }
  }

  async function rollbackCurrentBundle(bundle: ReceivedBundleDto) {
    if (rollingBack.current || !bundle.can_request_rollback || !bundle.import_id) return;
    rollingBack.current = true;
    setBusy("bundle-import");
    setError(null);
    try {
      const rolledBack = await invokeCommand<ReceivedBundleDto>("rollback_imported_bundle", {
        request: {
          bundle_id: bundle.bundle_id,
          import_id: bundle.import_id
        }
      });
      ++revision.current;
      setStagedBundles(current => current.map(item =>
        item.bundle_id === bundle.bundle_id && item.import_id === bundle.import_id
          ? { ...rolledBack, staging_path: item.staging_path }
          : item
      ));
      setReceiveReport((current) => {
        if (!current?.bundle || current.bundle.bundle_id !== bundle.bundle_id) return current;
        return { ...current, bundle: rolledBack };
      });
      setToast(t("已撤回：{name}", { name: rolledBack.display_name }));
    } catch (nextError) {
      setError(t(rollbackFailureLabel(errorMessage(nextError))));
      await refreshStagedBundles().catch(() => undefined);
    } finally {
      rollingBack.current = false;
      setBusy(null);
    }
  }

  async function deleteCurrentStagedBundle(bundle: ReceivedBundleDto) {
    setBusy("receive");
    setError(null);
    try {
      await invokeCommand<boolean>("delete_staged_bundle", { bundleId: bundle.bundle_id });
      ++revision.current;
      setStagedBundles((current) => current.filter((item) => item.bundle_id !== bundle.bundle_id));
      setReceiveReport((current) => {
        if (!current?.bundle || current.bundle.bundle_id !== bundle.bundle_id) return current;
        return { ...current, bundle: markBundleDeleted(current.bundle) };
      });
      setToast("已删除暂存资料包");
    } catch (nextError) {
      setError(errorMessage(nextError));
    } finally {
      setBusy(null);
    }
  }
  return {
    stagedBundles, refreshStagedBundles,
    importCurrentStagedBundle, rollbackCurrentBundle, deleteCurrentStagedBundle,
  };
}

