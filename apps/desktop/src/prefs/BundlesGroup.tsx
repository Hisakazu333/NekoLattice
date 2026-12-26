/* 设置 · 存储与记录。暂存副本到期后，导入记录仍可单独存在。 */
import { useRef, useState } from "react";
import { useAppContext } from "../context/AppContext";
import { bundleImportStatusView, bundleTypeLabel, isPendingInboxBundle } from "../bundleState";
import { useNav } from "../shell/nav";
import { fmt } from "../shell/model";
import type { ReceivedBundleDto } from "../types";
import { Group, Row } from "../ui/lattice";
import { bundleParent, ConfirmRow } from "./parts";

function BundleRow({ bundle }: { bundle: ReceivedBundleDto }) {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const trigger = useRef<HTMLButtonElement>(null);
  const [confirm, setConfirm] = useState(false);
  const view = bundleImportStatusView(bundle, t);
  const canUndo = view.nextAction === "request_rollback" && !!bundle.import_id;
  const sub = [
    bundleTypeLabel(bundle.bundle_type, t),
    bundle.staging_path || bundle.total_bytes ? fmt(bundle.total_bytes) : null,
    t(view.detail || view.label)
  ].filter(Boolean).join(" · ");

  if (confirm && canUndo) {
    return <ConfirmRow
      title={t("撤回「{name}」的导入？", { name: bundle.display_name })}
      sub={t("将删除本次导入的 {n} 个文件。文件有改动时会停止。", { n: bundle.rollback_file_count })}
      yes={t("撤回导入")} busy={ctx.busy === "bundle-import"}
      onNo={() => {
        setConfirm(false);
        requestAnimationFrame(() => trigger.current?.focus());
      }}
      onYes={async () => {
        await ctx.rollbackCurrentBundle(bundle);
        setConfirm(false);
      }}
    />;
  }
  return (
    <Row title={bundle.display_name} sub={sub}>
      {canUndo && (
        <button ref={trigger} type="button" className="btn" disabled={ctx.busy === "bundle-import"} onClick={() => setConfirm(true)}>{t("撤回导入")}</button>
      )}
      {isPendingInboxBundle(bundle) && (
        <button type="button" className="btn" onClick={() => nav.go("activity")}>{t("去处理")}</button>
      )}
    </Row>
  );
}

export function BundlesGroup() {
  const ctx = useAppContext();
  const { t } = ctx;
  const bundles = ctx.stagedBundles.filter((bundle) => bundle.staging_status !== "deleted");
  const stageDir = bundleParent(bundles.find(bundle => bundle.staging_path)?.staging_path);
  const importDir = bundleParent(bundles.find(bundle => bundle.import_path)?.import_path);
  const side = (
    <div className="confirm-actions">
      {stageDir && <button type="button" className="btn btn--plain" onClick={() => void ctx.openPath(stageDir)}>{t("打开暂存区")}</button>}
      {importDir && <button type="button" className="btn btn--plain" onClick={() => void ctx.openPath(importDir)}>{t("打开导入区")}</button>}
    </div>
  );

  return (
    <Group title={t("资料包导入区")} side={side}>
      {bundles.length
        ? bundles.map((bundle) => <BundleRow key={JSON.stringify([bundle.bundle_id, bundle.import_id, bundle.can_request_rollback])} bundle={bundle} />)
        : <Row title={t("没有资料包")} sub={t("收到的资料包先放在这里，确认后才导入")} />}
    </Group>
  );
}
