/* 原型 accessPage()：「接入」。本机接入随应用常驻（只监听 127.0.0.1），没有开关，只显示真实地址；
   MCP 还没做，标「规划中」。应用卡片来自真实授权；申请中的应用要你输入它给出的授权码才算授权。 */
import { useState } from "react";
import { useAppContext } from "../context/AppContext";
import { copyTextToClipboard, errorMessage } from "../context/helpers";
import { useNav } from "../shell/nav";
import { Ic, Pix, Spinner } from "../ui/icons";
import { AlwaysTag, PlannedTag, Seg, Switch, cx } from "../ui/lattice";
import { AppCard } from "./access/AppCard";

export function AccessPage() {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const [adding, setAdding] = useState(false);
  const status = ctx.localBridgeStatus;
  const active = status?.active ?? false;
  const address = status ? `http://${status.bind_host}:${status.port}` : "";
  const asking = status?.pending_authorization_client ?? null;

  return (
    <div className="page narrow">
      <div className="access-ch">
        <div className={cx("ch", active && "is-on")}>
          <span className={cx("icon-tile", active && "ctile c-violet")}><Pix name="bot" /></span>
          <div className="row-main">
            <strong>{t("本机接入")}</strong>
            <span>{active ? <span className="mono">{status?.bind_host}:{status?.port}</span> : status?.last_error ?? t("没有运行")}</span>
          </div>
          <AlwaysTag />
        </div>
        <div className="ch is-plan">
          <span className="icon-tile"><Pix name="link" /></span>
          <div className="row-main"><strong>{t("MCP 服务")}<PlannedTag /></strong><span>{t("未开放")}</span></div>
          <Switch on={false} label={t("MCP 服务（规划中）")} disabled onChange={() => undefined} />
        </div>
      </div>

      <div className="group-h access-h">
        <h2>{t("应用")}</h2>
        <span className="count">{ctx.localBridgeAuthorizations.length}</span>
        <div className="access-h-act">
          <button type="button" className="btn btn--plain" onClick={() => nav.go("history:ai")}>{t("调用记录")}</button>
          <button type="button" className="btn btn--plain" disabled={ctx.busy === "open"} onClick={() => void ctx.pruneLocalBridgeAuthorizations()}>{t("清理过期")}</button>
          <button type="button" className="btn" disabled={!active || adding} title={active ? undefined : t("本机接入没有运行")} onClick={() => setAdding(true)}>
            <Ic name="plus" size="sm" />{t("添加应用")}
          </button>
        </div>
      </div>
      <div className={cx("app-cards", !active && "is-paused")}>
        {asking && <AskingCard client={asking} />}
        {adding && !asking && <AddPanel address={address} onCancel={() => setAdding(false)} />}
        {ctx.localBridgeAuthorizations.map((auth) => <AppCard key={auth.client_id} auth={auth} />)}
        {ctx.localBridgeAuthorizations.length === 0 && !asking && !adding && (
          <div className="resolved" style={{ padding: "6px 2px" }}><Ic name="bot" size="sm" />{t("还没有应用接入")}</div>
        )}
      </div>

      <div className="app-later">
        <div><span className="icon-tile icon-tile--sm"><Ic name="spark" /></span><strong>NekoPapa</strong><PlannedTag /></div>
        <div><span className="icon-tile icon-tile--sm"><Ic name="link" /></span><strong>{t("MCP 客户端")}</strong><PlannedTag /></div>
      </div>

      <div className="group-h access-h"><h2>{t("始终不允许")}</h2></div>
      <div className="never">
        <span><Ic name="x" size="xs" />{t("执行命令和远程终端")}</span>
        <span><Ic name="x" size="xs" />{t("读取本机文件路径")}</span>
        <span><Ic name="x" size="xs" />{t("写别的应用的目录")}</span>
      </div>
    </div>
  );
}

/** 应用发来了授权申请：它会在自己那边显示一串授权码，你在这里输入，一致才授权 */
function AskingCard({ client }: { client: string }) {
  const ctx = useAppContext();
  const { t } = ctx;
  const code = ctx.localBridgeAuthorizationCode;
  return (
    <article className="app-card app-add">
      <header className="app-h">
        <span className="icon-tile ctile c-violet"><Pix name="bot" /></span>
        <div className="row-main"><strong>{client}</strong><span><span className="mono">{client}</span> · {t("刚刚发来申请")}</span></div>
        <span />
      </header>
      <form
        className="app-req"
        onSubmit={(event) => { event.preventDefault(); if (code.trim()) void ctx.confirmLocalBridgeAuthorization(); }}
      >
        <div className="row-main"><strong>{t("申请授权")}</strong><span>{t("输入它显示的授权码")}</span></div>
        <label className="code">
          <span>{t("授权码")}</span>
          <input
            className="input input--text num"
            placeholder="XXX-XXX"
            value={code}
            onChange={(event) => ctx.setLocalBridgeAuthorizationCode(event.currentTarget.value)}
          />
        </label>
        <div className="confirm-actions">
          <button type="submit" className="btn btn--primary" disabled={!code.trim() || ctx.busy === "open"}>{t("一致，授权")}</button>
        </div>
      </form>
    </article>
  );
}

/** 添加应用：这里只给接入地址、等应用自己发来申请；MCP 规划中 */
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
        <span className="icon-tile ctile c-blue is-live"><Pix name="plus" /></span>
        <div className="row-main"><strong>{t("添加应用")}</strong><span className="app-wait"><Spinner />{t("等应用发来申请")}</span></div>
        <button type="button" className="btn btn--plain" onClick={onCancel}>{t("取消")}</button>
      </header>
      <div className="perm">
        <span>{t("接入方式")}</span>
        <span />
        <Seg
          label={t("接入方式")}
          items={[["local", t("本机接入")], ["mcp", "MCP"]] as const}
          value="local"
          disabled={(value) => value === "mcp"}
          onChange={() => undefined}
        />
      </div>
      <div className="perm">
        <span>{t("接入地址")}</span>
        <span className="mono">{address}</span>
        <button type="button" className="btn btn--plain" onClick={copy}><Ic name="copy" size="sm" />{t("复制")}</button>
      </div>
      <div className="perm">
        <span>{t("自检")}</span>
        <span className="mono" style={{ color: "var(--text-2)" }}>{ctx.localBridgeCheck ?? ""}</span>
        <button type="button" className="btn btn--plain" disabled={ctx.busy === "open"} onClick={() => void ctx.runLocalBridgeSelfCheck()}>{t("运行")}</button>
      </div>
    </article>
  );
}
