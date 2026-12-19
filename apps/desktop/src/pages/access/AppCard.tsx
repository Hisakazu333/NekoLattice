/* 原型 appCard()：一个已授权的本机应用。每项权限对应一个真实授权范围（scope）：
   已授权的可以在这里撤销；没授权的要应用自己重新申请，这里不能直接给。 */
import { useAppContext } from "../../context/AppContext";
import { ago } from "../../shell/model";
import { useNav } from "../../shell/nav";
import type { LocalBridgeAuthorizationDto } from "../../types";
import { Ic, Pix } from "../../ui/icons";
import { PlannedTag, Seg } from "../../ui/lattice";

export const PERMS = [
  ["device.read", "查看设备", "read", "只读", "看到可信设备的名称和在线状态"],
  ["transfer.status.read", "查看传输状态", "read", "只读", "看到传输进度和结果"],
  ["bundle.read", "查看资料包内容", "read", "只读", "看到导入区里资料包的清单"],
  ["bundle.send", "发送资料包", "write", "会发出", "会把资料包发到可信设备上"],
  ["bundle.import.request", "导入和撤回资料包", "write", "会写入", "会把资料包写进 NekoLattice 导入区，或撤回导入"]
] as const;

function expiry(t: (text: string, vars?: Record<string, string | number>) => string, at: number | null): string {
  if (!at) return t("不过期");
  const days = Math.ceil((at - Date.now()) / 86400000);
  return days <= 0 ? t("已过期") : t("还剩 {n} 天", { n: days });
}

export function AppCard({ auth }: { auth: LocalBridgeAuthorizationDto }) {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const waiting = ctx.localBridgePendingActions.filter((action) => action.client_id === auth.client_id).length;
  const busy = ctx.busy === "open";
  const used = auth.last_used_at_ms ? t("{ago}用过", { ago: ago(auth.last_used_at_ms, t) }) : t("还没用过");

  const revokeAll = async () => {
    for (const scope of auth.scopes) await ctx.revokeLocalBridgeAuthorization(auth, scope);
  };

  return (
    <article className="app-card">
      <header className="app-h">
        <span className="icon-tile ctile c-violet"><Pix name="bot" /></span>
        <div className="row-main">
          <strong title={t("名称由应用自己声明，按 ID 区分")}>
            {auth.display_name}{auth.app_kind && <span className="tag">{auth.app_kind}</span>}
          </strong>
          <span><span className="mono">{auth.client_id}</span> · {used} · {expiry(t, auth.expires_at_ms)}</span>
        </div>
        <button type="button" className="btn btn--plain is-danger" disabled={busy} onClick={() => void revokeAll()}>{t("全部撤销")}</button>
      </header>
      <div className="perms">
        {PERMS.map(([scope, label, risk, effect, tip]) => {
          const granted = (auth.scopes as readonly string[]).includes(scope);
          return (
            <div className="perm" key={scope}>
              <span>{t(label)}</span>
              <span className={`risk risk--${risk}`} title={t(tip)}>{t(effect)}</span>
              <Seg
                label={`${auth.display_name}：${t(label)}`}
                items={[["no", t("不允许")], ["yes", t("允许")]] as const}
                value={granted ? "yes" : "no"}
                disabled={(value) => busy || (value === "yes" && !granted)}
                onChange={(next) => { if (next === "no") void ctx.revokeLocalBridgeAuthorization(auth, scope); }}
              />
            </div>
          );
        })}
        <div className="perm is-plan">
          <span>{t("用算力、用应用工具")}</span>
          <PlannedTag />
          <Seg label={t("用算力、用应用工具（规划中）")} items={[["no", t("不允许")], ["yes", t("允许")]] as const} value="no" disabled onChange={() => undefined} />
        </div>
      </div>
      {waiting > 0 && (
        <button type="button" className="app-foot link" onClick={() => nav.go("activity")}>
          {t("{n} 项等你确认", { n: waiting })}<Ic name="chev" size="xs" />
        </button>
      )}
    </article>
  );
}
