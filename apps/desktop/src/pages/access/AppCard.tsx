/* 原型 appCard()：一个已授权的本机应用。每项权限对应一个真实授权范围（scope）：
   已授权的可以在这里撤销；没授权的要应用自己重新申请，这里不能直接给。 */
import { useAppContext } from "../../context/AppContext";
import { ago } from "../../shell/model";
import { useNav } from "../../shell/nav";
import { AppExpiry } from "./AppExpiry";
import { type ClientGrant } from "./grants";
import { Ic, Pix } from "../../ui/icons";

export const PERMS = [
  ["device.read", "查看设备", "read", "只读", "看到可信设备的名称和在线状态"],
  ["transfer.status.read", "查看传输状态", "read", "只读", "看到传输进度和结果"],
  ["workspace.changes.read", "工作区变更通知", "read", "只读", "显示共享文件夹内的相对路径和操作，不含文件内容"],
  ["bundle.read", "查看资料包内容", "read", "只读", "看到导入区里资料包的清单"],
  ["bundle.send", "发送资料包", "write", "会发出", "会把资料包发到可信设备上"],
  ["bundle.import.request", "导入和撤回资料包", "write", "会写入", "会把资料包写进 NekoLattice 导入区，或撤回导入"]
] as const;

export function AppCard({ auth }: { auth: ClientGrant }) {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const waiting = ctx.localBridgePendingActions.filter((action) => action.client_id === auth.client_id && action.client_app_kind === auth.app_kind).length;
  const busy = ctx.busy === "open";
  const used = auth.last_used_at_ms ? t("{ago}用过", { ago: ago(auth.last_used_at_ms, t) }) : t("还没用过");

  const granted = PERMS.filter(([scope]) => auth.expireByScope.has(scope));
  const unavailable = PERMS.filter(([scope]) => !auth.expireByScope.has(scope));
  const sharedTerm = granted.length > 1 && new Set(auth.expireByScope.values()).size === 1;

  return (
    <article className="app-card">
      <header className="app-h">
        <span className="icon-tile ctile"><Pix name="bot" /></span>
        <div className="row-main">
          <strong title={t("名称由应用自己声明，按 ID 区分")}>
            {auth.display_name}{auth.app_kind && <span className="tag">{auth.app_kind}</span>}
          </strong>
          <span><span className="mono">{auth.client_id}</span> · {used}</span>
        </div>
        {granted.length > 1 && <button type="button" className="btn btn--plain is-danger" disabled={busy}
          onClick={() => void ctx.revokeLocalBridgeAuthorization(auth, "all")}>{t("全部撤销")}</button>}
      </header>
      {sharedTerm && <div className="app-term"><AppExpiry until={auth.expireByScope.get(granted[0][0]) ?? null} /></div>}
      <div className="perms">
        {granted.map(([scope, label, risk, effect, tip]) => (
          <div className="perm" key={scope}>
            <span>{t(label)}{!sharedTerm &&
              <small className="grant-until"><AppExpiry until={auth.expireByScope.get(scope) ?? null} /></small>}
            </span>
            <span className={`risk risk--${risk}`} title={t(tip)}>{t(effect)}</span>
            <button type="button" className="btn btn--plain is-danger" disabled={busy}
              aria-label={t("撤销授权") + " · " + t(label)}
              onClick={() => void ctx.revokeLocalBridgeAuthorization(auth, scope)}>{t("撤销授权")}</button>
          </div>
        ))}
        {unavailable.length > 0 && (
          <details className="perm-off">
            <summary>{t("未授权")} · {unavailable.length}</summary>
            <ul>{unavailable.map(([scope, label]) => <li key={scope}>{t(label)}</li>)}</ul>
          </details>
        )}
      </div>
      {waiting > 0 && (
        <button type="button" className="app-foot link" onClick={() => nav.go("activity")}>
          {t("{n} 项等你确认", { n: waiting })}<Ic name="chev" size="xs" />
        </button>
      )}
    </article>
  );
}
