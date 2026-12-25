/* 在投递区以外松手时停下来选收件人，绝不沿用上次选中的设备。 */
import { useState } from "react";
import type { DeviceDto } from "../types";
import { matchesTrustedDevice } from "./peerIdentity";
import { useAppContext } from "../context/AppContext";
import { lastPathSegment } from "../context/helpers";
import { Art, Ic, Thumb } from "../ui/icons";
import { SendDialog } from "../ui/SendDialog";
import { fmt, useDeviceViews } from "./model";
import { RouteNotice } from "../pages/pair/CodeLink";
import { useValidatedTicket } from "../pages/pair/useValidatedTicket";
import { Seg } from "../ui/lattice";
import { useNav } from "./nav";

export function DropPicker() {
  const ctx = useAppContext();
  const { t, selectedPaths: paths, plan } = ctx;
  const nav = useNav();
  const devices = useDeviceViews(ctx).filter(d => d.nearby?.trust_state === "Trusted");
  const [target, setTarget] = useState<DeviceDto | null>(null);
  const selected = devices.find(d => target && d.trusted && matchesTrustedDevice(target, d.trusted));
  const [way, setWay] = useState<"near" | "code">("near");
  const [text, setText] = useState("");
  const byCode = way === "code";
  const { ticket, problem, own, checking } = useValidatedTicket(byCode ? text : "", ctx.snapshot?.device_identity.device_id);
  const error = own ? t("这是你自己的收件码") : problem ? t(problem)
    : !checking && text.trim() && !ticket ? t("这不是收件码") : "";
  const scanning = ctx.busy === "scan";
  const close = () => ctx.clearQueue();
  const send = () => {
    if (scanning || !plan) return;
    if (byCode) {
      if (!ticket) return;
      close();
      void ctx.sendPathsToCode(text, paths);
      nav.go("activity");
      return;
    }
    if (!selected?.nearby) return;
    close();
    void ctx.sendDroppedPathsTo(selected.nearby, paths);
    nav.go(`dev:${selected.id}`);
  };
  return (
    <SendDialog title={t("选择接收设备")} close={close}>
      <div className="picked-files">
        {paths.map(path => (
          <div className="list-row" key={path} title={path}>
            <Thumb name={lastPathSegment(path)} size="xs" />
            <span className="t">{lastPathSegment(path)}</span>
            <button type="button" className="btn btn--plain btn--icon" aria-label={t("移除") + " " + lastPathSegment(path)}
              onClick={() => ctx.removePath(path)}><Ic name="x" size="sm" /></button>
          </div>
        ))}
      </div>
      <Seg<"near" | "code"> label={t("怎么连")} value={way} onChange={next => {
        setWay(next);
        setTarget(null);
        setText("");
      }} items={[["near", t("在附近")], ["code", t("用收件码")]]} />
      {byCode ? (
        <div className="picked-code">
          <input className="input mono" value={text} onChange={event => setText(event.currentTarget.value)}
            aria-label={t("对方的收件码")} placeholder={t("贴上对方的收件码")} autoFocus
            autoComplete="off" spellCheck={false} aria-invalid={!!error} />
          {checking && <p className="group-foot" role="status">{t("正在检查…")}</p>}
          {error && <p className="state-bad" role="alert">{error}</p>}
          {ticket && <>
            <p className="group-foot" role="status">{t("发给 {name}", { name: ticket.name || t("对方的设备") })}</p>
            <RouteNotice ticket={ticket} />
          </>}
        </div>
      ) : <div className="picked-devices" role="group" aria-label={t("设备")}>
        {devices.map(({ id, name, art, os, nearby }, index) => (
          <button key={id} type="button" data-initial={index === 0 ? "" : undefined}
            className="recipient" aria-pressed={id === selected?.id} onClick={() => setTarget(nearby)}>
            <Art id={art} />
            <span className="t">{name}</span>
            {selected?.id === id ? <Ic name="check" /> : <small>{os}</small>}
          </button>
        ))}
        {!devices.length && <p className="group-foot">{t("没有在线的配对设备")}</p>}
      </div>}
      {ctx.error && <p className="state-bad" role="alert">{t(ctx.error)}</p>}
      <div className="confirm-actions">
        <span className="picked-info" role="status">{scanning ? t("正在检查…") : plan ? t("{n} 项", { n: plan.file_count }) + " · " + fmt(plan.total_bytes)
          : t("{n} 项", { n: paths.length })}</span>
        <button className="btn btn--plain" type="button" onClick={close}>{t("取消")}</button>
        {!plan && !scanning
          ? <button className="btn btn--primary" type="button" onClick={() => void ctx.scanPaths()}>{t("重试")}</button>
          : byCode || devices.length > 0
          ? <button className="btn btn--primary" type="button" disabled={(byCode ? !ticket : !selected) || scanning || !plan} onClick={send}>{t("发送")}</button>
          : <button className="btn btn--primary" type="button" onClick={() => { close(); nav.go("pair"); }}>{t("配对新设备")}</button>}
      </div>
    </SendDialog>
  );
}
