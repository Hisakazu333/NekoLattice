/* 「等你决定」里本机接入和资料包的卡片：应用申请授权（输入应用给出的授权码）、应用想执行的动作、
   收到待导入的资料包。按钮都接 AppContext 里已有的本机接入 / 资料包命令。 */
import { useAppContext } from "../../context/AppContext";
import { lastPathSegment } from "../../context/helpers";
import { bundleCanUseImportStrategy, bundleImportStatusView, bundleTypeLabel } from "../../bundleState";
import { fmt, trustedName } from "../../shell/model";
import { useNav } from "../../shell/nav";
import type { LocalBridgePendingActionDto, ReceivedBundleDto } from "../../types";
import { Ic } from "../../ui/icons";

export function BridgeAuthCard({ client }: { client: string }) {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const code = ctx.localBridgeAuthorizationCode;
  return (
    <div className="card decide">
      <div className="decide-h"><span className="dot dot--live" />{t("{name} 申请授权", { name: client })}</div>
      <div className="decide-body">
        <div className="decide-title">{t("核对它给你的授权码")}</div>
        <div className="decide-meta"><span className="mono">{client}</span><span>·</span><span>{t("仅本机")}</span></div>
        <form
          className="auth-code"
          onSubmit={(event) => { event.preventDefault(); if (code.trim()) void ctx.confirmLocalBridgeAuthorization(); }}
        >
          <span>{t("授权码")}</span>
          <input
            className="input input--text num"
            aria-label={t("授权码")}
            placeholder="XXX-XXX"
            value={code}
            onChange={(event) => ctx.setLocalBridgeAuthorizationCode(event.currentTarget.value)}
          />
        </form>
        <div className="actions">
          <button type="button" className="btn" onClick={() => nav.go("access")}>{t("查看接入")}</button>
          <button
            type="button"
            className="btn btn--primary"
            disabled={!code.trim() || ctx.busy === "open"}
            onClick={() => void ctx.confirmLocalBridgeAuthorization()}
          >
            {t("一致，授权")}
          </button>
        </div>
      </div>
    </div>
  );
}

const ACTION_LABEL: Record<string, string> = {
  "bundle.send": "想发送资料包",
  "bundle.import": "想导入资料包",
  "bundle.rollback": "想撤回导入"
};

export function BridgeActionCard({ action }: { action: LocalBridgePendingActionDto }) {
  const ctx = useAppContext();
  const { t } = ctx;
  const target = action.target_device_id
    ? ctx.trustedDevices.find((item) => item.device_id === action.target_device_id)
    : undefined;
  const subject = (action.bundle_root && lastPathSegment(action.bundle_root)) || action.bundle_type || t("资料包");
  const sends = action.action_kind === "bundle.send";
  return (
    <div className="card decide">
      <div className="decide-h">
        <span className="dot dot--live" />{action.client_display_name} {t(ACTION_LABEL[action.action_kind] ?? action.action_kind)}
      </div>
      <div className="decide-body">
        <div className="decide-title">{subject}</div>
        <div className="decide-meta">
          <span className="mono">{action.client_id}</span>
          {sends && <><span>·</span><span>{t("发给 {name}", { name: target ? trustedName(target) : action.target_device_id ?? t("对方") })}</span></>}
          {action.bundle_type && <><span>·</span><span>{bundleTypeLabel(action.bundle_type)}</span></>}
          <span className="risk risk--write">{t(sends ? "会发出" : "会写入")}</span>
        </div>
        <div className="actions">
          <button type="button" className="btn" disabled={ctx.busy === "open"} onClick={() => void ctx.respondLocalBridgePendingAction(action, false)}>{t("拒绝")}</button>
          <button type="button" className="btn btn--primary" disabled={ctx.busy === "open"} onClick={() => void ctx.respondLocalBridgePendingAction(action, true)}>{t("允许")}</button>
        </div>
      </div>
    </div>
  );
}

export function BundleCard({ bundle }: { bundle: ReceivedBundleDto }) {
  const ctx = useAppContext();
  const { t } = ctx;
  const view = bundleImportStatusView(bundle, t);
  const busy = ctx.busy === "bundle-import";
  const strategy = bundle.can_import_now
    ? "reject"
    : bundleCanUseImportStrategy(bundle, "rename") ? "rename"
      : bundleCanUseImportStrategy(bundle, "skip_conflicts") ? "skip_conflicts" : null;
  const label = strategy === "rename" ? "重命名导入" : strategy === "skip_conflicts" ? "跳过冲突导入" : "导入";

  return (
    <div className="card decide">
      <div className="decide-h"><Ic name="inbox" size="sm" />{t("收到资料包")}</div>
      <div className="decide-body">
        <div className="decide-title">{bundle.display_name}</div>
        <div className="decide-meta">
          <span>{bundleTypeLabel(bundle.bundle_type)}</span><span>·</span>
          <span className="num">{fmt(bundle.total_bytes)}</span><span>·</span>
          <span>{t("{n} 个文件", { n: bundle.file_count })}</span>
          {bundle.source_app && <><span>·</span><span>{t("来自 {app}", { app: bundle.source_app })}</span></>}
        </div>
        <div className="dest"><Ic name="info" size="xs" />{t(view.detail)}</div>
        <div className="actions">
          <button type="button" className="btn" disabled={ctx.busy === "open"} onClick={() => void ctx.deleteCurrentStagedBundle(bundle)}>{t("删除")}</button>
          <button
            type="button"
            className="btn btn--primary"
            disabled={!strategy || busy}
            onClick={() => { if (strategy) void ctx.importCurrentStagedBundle(bundle, strategy); }}
          >
            {t(strategy ? label : "仅保存")}
          </button>
        </div>
      </div>
    </div>
  );
}
