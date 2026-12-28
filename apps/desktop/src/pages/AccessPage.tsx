/* 原型 accessPage()：「接入」。本机接入随应用常驻（只监听 127.0.0.1），没有开关，只显示真实地址；
   应用卡片来自真实授权；申请中的应用要你输入它给出的授权码才算授权。 */
import { useEffect, useState } from "react";
import { useAppContext } from "../context/AppContext";
import { copyTextToClipboard, errorMessage } from "../context/helpers";
import { useNav } from "../shell/nav";
import { Ic, Pix, Spinner } from "../ui/icons";
import { AlwaysTag, cx } from "../ui/lattice";
import { BridgeAuthCard } from "./tasks/DecideCards";
import { useExpired } from "../ui/useDeadline";
import { activeGrants, clientKey } from "./access/grants";
import { AppCard } from "./access/AppCard";

export function AccessPage() {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const [adding, setAdding] = useState(false);
  const status = ctx.localBridgeStatus;
  const active = status?.active ?? false;
  const address = status?.bind_host && status.port ? `http://${status.bind_host}:${status.port}` : "";
  const asking = status?.pending_authorization ?? null;
  const grants = activeGrants(ctx.localBridgeAuthorizations);
  const ends = grants.flatMap(a => [...a.expireByScope.values()]).filter((v): v is number => v != null);
  useExpired(ends.length ? Math.min(...ends) + 1 : null);
  useEffect(() => { if (asking || !active) setAdding(false); }, [asking, active]);

  return (
    <div className="page narrow">
      <div className={cx("ch", active && "is-on")}>
        <span className={cx("icon-tile", active && "ctile")}><Pix name="bot" /></span>
        <div className="row-main">
          <strong>{t("本机接入")}</strong>
          {active && address ? <span className="mono">{status?.bind_host}:{status?.port}</span>
            : !active && <span>{t(status?.last_error || "没有运行")}</span>}
        </div>
        {active && <AlwaysTag />}
      </div>

      <div className="group-h access-h">
        <h2>{t("应用")}</h2>
        <span className="count">{grants.length}</span>
        <div className="access-h-act">
          <button type="button" className="btn btn--plain" onClick={() => nav.go("history:ai")}>{t("调用记录")}</button>
          <button type="button" className="btn btn--plain" disabled={ctx.busy === "open"}
            onClick={() => void ctx.pruneLocalBridgeAuthorizations()}>{t("清理过期")}</button>
          <button type="button" className="btn" disabled={!active || !address || adding || !!asking} title={active ? undefined : t("本机接入没有运行")} onClick={() => setAdding(true)}>
            <Ic name="plus" size="sm" />{t("添加应用")}
          </button>
        </div>
      </div>
      <div className={cx("app-cards", !active && "is-paused")}>
        {asking && <BridgeAuthCard key={asking.decision_id} request={asking} />}
        {adding && !asking && <AddPanel address={address} onCancel={() => setAdding(false)} />}
        {grants.map((auth) => <AppCard key={clientKey(auth)} auth={auth} />)}
        {grants.length === 0 && !asking && !adding && (
          <div className="resolved" style={{ padding: "6px 2px" }}><Ic name="bot" size="sm" />{t("还没有应用接入")}</div>
        )}
      </div>

      <div className="group-h access-h"><h2>{t("始终不允许")}</h2></div>
      <div className="never">
        <span><Ic name="x" size="xs" />{t("执行命令和远程终端")}</span>
        <span><Ic name="x" size="xs" />{t("查看完整的本机路径")}</span>
        <span><Ic name="x" size="xs" />{t("写别的应用的目录")}</span>
      </div>
    </div>
  );
}

/** 添加应用：这里只给接入地址、等应用自己发来申请 */
function AddPanel({ address, onCancel }: { address: string; onCancel: () => void }) {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const copy = () => {
    copyTextToClipboard(address)
      .then(() => nav.toast(t("已复制接入地址")))
      .catch((error) => ctx.setError(errorMessage(error)));
  };
  return (
    <article className="app-card app-add">
      <header className="app-h">
        <span className="icon-tile ctile is-live"><Pix name="plus" /></span>
        <div className="row-main"><strong>{t("添加应用")}</strong><span className="app-wait"><Spinner />{t("等应用发来申请")}</span></div>
        <button type="button" className="btn btn--plain" onClick={onCancel}>{t("取消")}</button>
      </header>
      <div className="perm">
        <span>{t("接入地址")}</span>
        <span className="mono">{address}</span>
        <button type="button" className="btn btn--plain" onClick={copy}><Ic name="copy" size="sm" />{t("复制")}</button>
      </div>
      <div className="perm">
        <span>{t("自检")}</span>
        <span className="mono" style={{ color: "var(--text-2)" }}>{t(ctx.localBridgeCheck ?? "")}</span>
        <button type="button" className="btn btn--plain" disabled={ctx.busy === "open"} onClick={() => void ctx.runLocalBridgeSelfCheck()}>{t("运行")}</button>
      </div>
    </article>
  );
}
