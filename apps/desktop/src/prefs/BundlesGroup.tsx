/* 设置 · 存储里的「资料包导入区」：列出导入区里每个资料包和它的状态。
   已导入、宿主说能撤回的可以撤回导入（rollback_imported_bundle）；还没导入的去「等你决定」里处理。 */
import { useAppContext } from "../context/AppContext";
import { bundleImportStatusView, bundleTypeLabel, isPendingInboxBundle } from "../bundleState";
import { useNav } from "../shell/nav";
import { fmt } from "../shell/model";
import type { ReceivedBundleDto } from "../types";
import { Group, Row } from "../ui/lattice";
import { stagingDir } from "./parts";

function BundleRow({ bundle }: { bundle: ReceivedBundleDto }) {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const view = bundleImportStatusView(bundle, t);
  const sub = `${bundleTypeLabel(bundle.bundle_type, t)} · ${fmt(bundle.total_bytes)} · ${t(view.detail || view.label)}`;

  return (
    <Row title={bundle.display_name} sub={sub}>
      {view.nextAction === "request_rollback" && (
        <button type="button" className="btn" disabled={ctx.busy === "bundle-import"} onClick={() => void ctx.rollbackCurrentBundle(bundle)}>{t("撤回导入")}</button>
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
  const stageDir = stagingDir(ctx.stagedBundles[0]?.staging_path);
  const side = (
    <button type="button" className="btn btn--plain" disabled={!stageDir} onClick={() => { if (stageDir) void ctx.openPath(stageDir); }}>{t("打开")}</button>
  );

  return (
    <Group title={t("资料包导入区")} side={side}>
      {bundles.length
        ? bundles.map((bundle) => <BundleRow key={bundle.bundle_id} bundle={bundle} />)
        : <Row title={t("没有资料包")} sub={t("收到的资料包先放在这里，确认后才导入")} />}
    </Group>
  );
}
