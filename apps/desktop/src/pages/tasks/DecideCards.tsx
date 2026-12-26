/* 「等你决定」里本机接入和资料包的卡片：应用申请授权（输入应用给出的授权码）、应用想执行的动作、
   收到待导入的资料包。按钮都接 AppContext 里已有的本机接入 / 资料包命令。 */
import { useId, useRef, useState } from "react";
import { useAppContext } from "../../context/AppContext";
import { lastPathSegment } from "../../context/helpers";
import { bundleCanUseImportStrategy, bundleImportStatusView, bundleTypeLabel } from "../../bundleState";
import { fmt, trustedName } from "../../shell/model";
import { useNav } from "../../shell/nav";
import { ConfirmRow } from "../../prefs/parts";
import { PERMS } from "../access/AppCard";
import { AppExpiry } from "../access/AppExpiry";
import { useExpired } from "../../ui/useDeadline";
import type { AuthorizationPrompt, LocalBridgePendingActionDto, ReceivedBundleDto } from "../../types";
import { Ic } from "../../ui/icons";
import { DecisionRow } from "./DecisionRow";

export function BridgeAuthCard({ request, showAccess = false }: { request: AuthorizationPrompt; showAccess?: boolean }) {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const [code, setCode] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const errorId = useId();
  const [mismatch, setMismatch] = useState(false);
  const busy = ctx.busy === "open";
  const scopes = [...new Set(request.scopes)];
  const matched = PERMS.filter(([scope]) => scopes.includes(scope));
  const normalized = code.trim().toUpperCase().replace(/^([0-9A-F]{3})([0-9A-F]{3})$/, "$1-$2");
  const expired = useExpired(request.expires_at_ms);
  const valid = !expired && !mismatch && /^[0-9A-F]{3}-[0-9A-F]{3}$/.test(normalized) && matched.length === scopes.length && scopes.length > 0 && !busy;

  async function authorize() {
    const result = await ctx.confirmLocalBridgeAuthorization(request.decision_id, normalized);
    const field = input.current;
    if (result !== "code_mismatch" || !field || field.value !== code) return;
    setMismatch(true);
    if (field.form?.contains(document.activeElement) || document.activeElement === document.body) {
      field.focus();
      field.select();
    }
  }

  const title = t("{name} 申请授权", { name: request.display_name });
  const reject = <button type="button" className="btn" disabled={busy}
    onClick={() => void ctx.confirmLocalBridgeAuthorization(request.decision_id, null)}>{t("拒绝")}</button>;
  const form = (
    <form className={showAccess ? undefined : "decide-body"} onSubmit={event => {
      event.preventDefault();
      if (valid) void authorize();
    }}>
      <div className="decide-meta">
        <bdi className="mono" title={t("名称由应用自己声明，按 ID 区分")}>{request.client_id}</bdi>
        <AppExpiry until={request.expires_at_ms} />
        {showAccess && <button type="button" className="btn btn--plain" onClick={() => nav.go("access")}>{t("查看接入")}</button>}
      </div>
      <div className="requested-scopes">
        {matched.map(([scope, label, risk, effect, tip]) => (
          <div key={scope} title={t(tip)}>
            <span>{t(label)}
              {scope === "workspace.changes.read" && <small className="grant-until">{t(tip)}</small>}
            </span>
            <span className={`risk risk--${risk}`}>{t(effect)}</span>
          </div>
        ))}
      </div>
      <label className="auth-code">
        <span>{t("授权码")}</span>
        <input ref={input} className="input input--text num" aria-label={t("授权码")} placeholder={t("输入它显示的授权码")}
          aria-invalid={mismatch || undefined} aria-describedby={mismatch ? errorId : undefined}
          autoComplete="off" spellCheck={false} value={code}
          onChange={event => { setCode(event.currentTarget.value); setMismatch(false); }} />
        {mismatch && <span id={errorId} className="code-error" role="alert">{t("授权码不匹配")}</span>}
      </label>
      <div className="actions">
        {reject}
        <button type="submit" className="btn btn--primary" disabled={!valid}>{t("一致，授权")}</button>
      </div>
    </form>
  );

  if (showAccess) {
    const scope = matched.length === 1 && scopes.length === 1 ? t(matched[0][1]) : t("权限") + " · " + t("{n} 项", { n: scopes.length });
    return (
      <DecisionRow icon="key" title={title} actions={reject} review
        meta={<>{scope} · <AppExpiry until={request.expires_at_ms} compact /></>}>
        {form}
      </DecisionRow>
    );
  }
  return (
    <article className="card decide">
      <div className="decide-h"><span className="dot dot--live" />{title}</div>
      {form}
    </article>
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
  const subject = (action.bundle_root && lastPathSegment(action.bundle_root)) || action.staged_bundle_id || t("资料包");
  const sends = action.action_kind === "bundle.send";
  const title = `${action.client_display_name} ${t(ACTION_LABEL[action.action_kind] ?? action.action_kind)}`;
  const reject = <button type="button" className="btn" disabled={ctx.busy === "open"}
    onClick={() => void ctx.respondLocalBridgePendingAction(action, false)}>{t("拒绝")}</button>;
  const type = action.bundle_type || action.expected_bundle_type;
  return (
    <DecisionRow icon="bot" title={title} review actions={reject}
      meta={<>
        <bdi>{subject}</bdi>
        {sends && <span>{t("发给 {name}", { name: target ? trustedName(target) : action.target_device_id ?? t("对方") })}</span>}
      </>}>
      <div className="decide-meta">
        <bdi className="mono">{action.client_id}</bdi>
        {type && <span>{bundleTypeLabel(type, t)}</span>}
        <span className="risk risk--write">{t(sends ? "会发出" : "会写入")}</span>
      </div>
      <div className="actions">
        {reject}
        <button type="button" className="btn btn--primary" disabled={ctx.busy === "open"}
          onClick={() => void ctx.respondLocalBridgePendingAction(action, true)}>{t("允许")}</button>
      </div>
    </DecisionRow>
  );
}

export function BundleCard({ bundle }: { bundle: ReceivedBundleDto }) {
  const ctx = useAppContext();
  const { t } = ctx;
  const view = bundleImportStatusView(bundle, t);
  const [confirm, setConfirm] = useState(false);
  const remove = useRef<HTMLButtonElement>(null);
  const busy = ctx.busy === "bundle-import" || ctx.busy === "receive";
  const canChoose = bundle.import_allowed && !bundle.can_import_now;
  const rename = canChoose && bundleCanUseImportStrategy(bundle, "rename");
  const skip = canChoose && bundleCanUseImportStrategy(bundle, "skip_conflicts");
  const primary = bundle.can_import_now ? "reject" : rename ? "rename" : null;

  const conflicts = bundle.import_conflict_count;
  const conflict = conflicts > 0 ? t("{n} 个同名文件", { n: conflicts })
    : bundle.import_conflict || bundle.import_blocking_reason === "destination_exists" ? t("有冲突") : null;
  const confirmation = confirm ? (
    <ConfirmRow
      title={t("确定删除「{name}」？", { name: bundle.display_name })}
      sub={t("只删除暂存副本。收件文件夹里的文件会保留。")}
      yes={t("删除")} busy={busy}
      onNo={() => {
        setConfirm(false);
        requestAnimationFrame(() => remove.current?.focus());
      }}
      onYes={async () => {
        await ctx.deleteCurrentStagedBundle(bundle);
        setConfirm(false);
      }}
    />
  ) : null;

  return (
    <DecisionRow icon="inbox" title={bundle.display_name} className="decide-bundle" confirmation={confirmation}
      meta={<>
        <span>{t("收到资料包")} · {fmt(bundle.total_bytes)}</span>
        {conflict && <span className="task-warn"><Ic name="alert" size="xs" />{conflict}</span>}
      </>}
      actions={<>
        {skip && (
          <button type="button" className="btn" disabled={busy}
            onClick={() => void ctx.importCurrentStagedBundle(bundle, "skip_conflicts")}>
            {t("跳过冲突导入")}
          </button>
        )}
        {primary ? (
          <button type="button" className="btn btn--primary" disabled={busy}
            onClick={() => void ctx.importCurrentStagedBundle(bundle, primary)}>
            {rename ? t("重命名导入") : t("导入")}
          </button>
        ) : !skip && <span>{t("仅保存")}</span>}
      </>}
    >
      <div className="decide-h">
        <span>{bundleTypeLabel(bundle.bundle_type, t)} · {t("{n} 个文件", { n: bundle.file_count })}</span>
        {bundle.source_app && <span>{t("来自 {app}", { app: bundle.source_app })}</span>}
        <button ref={remove} type="button" className="btn btn--plain" disabled={busy}
          onClick={() => setConfirm(true)}>{t("删除")}</button>
      </div>
      <div className="dest"><Ic name="info" size="xs" />{t(view.detail)}</div>
    </DecisionRow>
  );
}
