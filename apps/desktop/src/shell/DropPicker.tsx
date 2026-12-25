/* 在投递区以外松手时停下来选收件人，绝不沿用上次选中的设备。 */
import { useState } from "react";
import { useAppContext } from "../context/AppContext";
import { lastPathSegment } from "../context/helpers";
import { Art, Ic, Thumb } from "../ui/icons";
import { SendDialog } from "../ui/SendDialog";
import { fmt, useDeviceViews } from "./model";
import { useNav } from "./nav";

export function DropPicker() {
  const ctx = useAppContext();
  const { t, selectedPaths: paths, plan } = ctx;
  const nav = useNav();
  const devices = useDeviceViews(ctx).filter(d => d.nearby?.trust_state === "Trusted");
  const [target, setTarget] = useState("");
  const selected = devices.find(d => d.id === target);
  const scanning = ctx.busy === "scan";
  const close = () => ctx.clearQueue();
  const send = () => {
    if (!selected?.nearby || scanning) return;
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
      <div className="picked-devices" role="group" aria-label={t("设备")}>
        {devices.map(({ id, name, art, os }, index) => (
          <button key={id} type="button" data-initial={index === 0 ? "" : undefined}
            className="recipient" aria-pressed={id === selected?.id} onClick={() => setTarget(id)}>
            <Art id={art} />
            <span className="t">{name}</span>
            {selected?.id === id ? <Ic name="check" /> : <small>{os}</small>}
          </button>
        ))}
        {!devices.length && <p className="group-foot">{t("没有在线的配对设备")}</p>}
      </div>
      {ctx.error && <p className="state-bad" role="alert">{t(ctx.error)}</p>}
      <div className="confirm-actions">
        <span className="picked-info">{plan ? t("{n} 项", { n: plan.file_count }) + " · " + fmt(plan.total_bytes)
          : t("{n} 项", { n: paths.length })}</span>
        <button className="btn btn--plain" type="button" onClick={close}>{t("取消")}</button>
        {devices.length > 0
          ? <button className="btn btn--primary" type="button" disabled={!selected || scanning} onClick={send}>{t("发送")}</button>
          : <button className="btn btn--primary" type="button" onClick={() => { close(); nav.go("pair"); }}>{t("配对新设备")}</button>}
      </div>
    </SendDialog>
  );
}
