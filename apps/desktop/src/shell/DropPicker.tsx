import { useMemo, useRef } from "react";
import { useAppContext } from "../context/AppContext";
import { lastPathSegment } from "../context/helpers";
import type { ManualBundleCreateDto } from "../types";
import { deliverDraft, draftBatches, emptyBundle, pinRecipient, resolveRecipient, switchTarget, textBytes, TEXT_LIMIT, type SendDraft } from "../context/sendDraft";
import { BundleSendCard } from "../pages/device/BundleSend";
import { TextSend } from "../pages/device/TextSend";
import { RouteNotice } from "../pages/pair/CodeLink";
import { useValidatedTicket } from "../pages/pair/useValidatedTicket";
import { Art, Ic, Spinner, Thumb } from "../ui/icons";
import { Seg } from "../ui/lattice";
import { SendDialog } from "../ui/SendDialog";
import { keyLabel } from "./Sidebar";
import { fmt, useDeviceViews } from "./model";
import { useNav } from "./nav";

/** One confirmation surface for clicks, paste, history and untargeted drops. */
export function DropPicker() {
  const { composer, t } = useAppContext();
  if (composer.replacement) {
    return (
      <SendDialog title={t("已有发送草稿")} close={composer.keep}>
        <div className="confirm-actions">
          <button type="button" className="btn" data-initial onClick={composer.keep}>{t("继续编辑")}</button>
          <button type="button" className="btn is-danger" onClick={composer.replaceDraft}>{t("丢弃并新建")}</button>
        </div>
      </SendDialog>
    );
  }
  return composer.draft && <Editor draft={composer.draft} />;
}

function Editor({ draft }: { draft: SendDraft }) {
  const ctx = useAppContext();
  const { composer, t } = ctx;
  const { picking, problem, plan, scanning, scanStatus, patch } = composer;
  const { paths, text, recipient, bundle, bundleNames } = draft;
  const nav = useNav();
  const saved = recipient?.kind === "saved" ? recipient.trusted : null;
  const devices = useDeviceViews(ctx).filter(d => d.nearby || d.id === saved?.device_id);
  const code = recipient?.kind === "code" ? recipient.code : "";
  const byCode = recipient?.kind === "code";
  const { ticket, problem: ticketProblem, own, checking } = useValidatedTicket(code, ctx.snapshot?.device_identity.device_id);
  const destination = resolveRecipient(recipient, ctx.trustedDevices, ctx.nearbyDevices, ticket ? code : null);
  const selected = destination?.kind === "device" ? devices.find(d => d.id === destination.device.id) : undefined;
  const targetName = selected?.name ?? (ticket ? ticket.name || t("对方的设备") : "");
  const invalidCode = own ? t("这是你自己的收件码") : ticketProblem ? t(ticketProblem)
    : !checking && code.trim() && !ticket ? t("这不是收件码") : "";
  const bytes = useMemo(() => text.trim() ? textBytes(text) : 0, [text]);
  const scanFailed = !!paths.length && !plan && !scanning;
  const valid = !!destination && !scanning && !picking && !scanFailed && bytes <= TEXT_LIMIT && !!(paths.length || bytes);
  const willQueue = !!ctx.busy || ctx.sendQueue.some(entry => !entry.paused);
  const folders = useMemo(() => {
    const found = new Set<string>();
    for (const item of plan?.items ?? []) {
      if (item.kind === "directory") found.add(lastPathSegment(item.path));
    }
    return found;
  }, [plan]);
  const submitted = useRef(false);
  const count = (plan?.file_count ?? paths.length) + (bytes > 0 ? 1 : 0);
  const size = (plan?.total_bytes ?? 0) + bytes;

  const batches = draftBatches(draft).length;

  const submit = async (packed?: ManualBundleCreateDto, confirmedAt = Date.now()) => {
    if ((!valid && !packed) || !destination || submitted.current) return;
    submitted.current = true;
    const sent = packed ? { ...draft, paths: [packed.staging_path], bundle: null,
      bundleNames: { [packed.staging_path]: packed.display_name } } : draft;
    const notify = recipient?.kind === "code" ? recipient.notify : undefined;
    // Let the existing transfer controls and the code animation stay usable during the send.
    composer.discard();
    const { outcome, remaining } = await deliverDraft(sent, batch =>
      ctx.sendCurrentTransfer(destination, batch.paths, batch.text, confirmedAt));
    notify?.(outcome);
    if (remaining) composer.restore(remaining);
  };

  if (bundle) {
    const direct = destination?.kind === "device" && !paths.length && !bytes;
    return (
      <SendDialog key="bundle" locked={picking} close={() => patch({ bundle: null })}
        title={direct ? t("发资料包给 {name}", { name: targetName }) : t("资料包")}>
        <BundleSendCard fields={bundle} onSend={direct ? submit : undefined} />
      </SendDialog>
    );
  }

  return (
    <SendDialog key="editor" title={t("新传输")} closeLabel={t("收起草稿")} close={composer.minimize} locked={picking}>
      {composer.waitingCount > 0 && (
        <button type="button" className="btn draft-next" onClick={composer.nextDraft} disabled={picking}>
          <Ic name="pen" size="sm" />{t("切换草稿")} · {composer.waitingCount + 1}
        </button>
      )}
      <div className="draft-target">
        <Seg<"near" | "code"> label={t("怎么连")} value={byCode ? "code" : "near"} onChange={way =>
          patch(switchTarget(draft, way))}
          items={[["near", t(saved ? "设备" : "在附近")], ["code", t("用收件码")]]} />
        {!byCode && <button className="btn btn--plain" type="button" onClick={() => {
          composer.minimize(); nav.go("pair");
        }}>{t("配对新设备")}</button>}
      </div>
      {byCode ? (
        <div className="picked-code">
          <input className="input mono" value={code}
            onChange={event => patch({ recipient: { kind: "code", code: event.target.value } })}
            aria-label={t("对方的收件码")} placeholder={t("贴上对方的收件码")}
            data-initial autoFocus={!code} autoComplete="off" spellCheck={false} aria-invalid={!!invalidCode} />
          {checking && <p className="group-foot" role="status">{t("正在检查…")}</p>}
          {invalidCode && <p className="state-bad" role="alert">{invalidCode}</p>}
          {ticket && <RouteNotice ticket={ticket} />}
        </div>
      ) : (
        <div className="picked-devices" role="group" aria-label={t("选择接收设备")} title={t("选择接收设备或填入对方连接码")}>
          {devices.map(({ id, name, art, os, nearby }) => (
            <button key={id} type="button" className="recipient" disabled={!nearby} aria-pressed={id === selected?.id}
              onClick={() => patch({ recipient: nearby && pinRecipient(nearby, ctx.trustedDevices) })}>
              <Art id={art} /><bdi className="t">{name}</bdi>
              {id === selected?.id ? <Ic name="check" /> : <small>{os}</small>}
            </button>
          ))}
          {saved && selected && !selected.online && (
            <p className="group-foot">{t("上次地址")} · <bdi className="mono">{saved.host}:{saved.port}</bdi></p>
          )}
          {recipient && !selected
            ? <p className="state-bad" role="alert">{t(recipient.kind === "saved" || devices.some(d => d.id === recipient.device.id)
              ? "设备身份已变更，已停止发送" : "这台设备不在线，等它上线再发")}</p>
            : !devices.length && <p className="group-foot">{t("没有在线的配对设备")}</p>}
        </div>
      )}
      <TextSend text={text} tooLong={bytes > TEXT_LIMIT} onChange={value => patch({ text: value })} onSubmit={() => void submit()} />
      <span className="sr" role="status">{!!paths.length && t("已加入 {n} 个路径", { n: paths.length })}</span>
      {paths.length > 0 && (
        <div className="picked-files" role="list" aria-label={t("发送清单")}>
          {paths.map(path => {
            const name = bundleNames[path] || lastPathSegment(path);
            return (
              <div role="listitem" className="list-row" key={path} title={path}>
                {bundleNames[path] ? <Ic name="disk" /> : <Thumb name={name} size="xs" group={folders.has(name)} />}
                <bdi className="t" aria-label={bundleNames[path] ? t("已创建资料包：{name}", { name }) : undefined}>{name}</bdi>
                <button type="button" className="btn btn--plain btn--icon" aria-label={t("移除") + " " + name}
                  onClick={() => composer.setPaths(paths.filter(item => item !== path))}><Ic name="x" size="sm" /></button>
              </div>
            );
          })}
        </div>
      )}
      <div className="draft-add">
        <button type="button" className="btn" disabled={picking} onClick={() => void composer.pick("files")}><Ic name="plus" />{t("文件")}</button>
        <button type="button" className="btn" disabled={picking} onClick={() => void composer.pick("folders")}><Ic name="folderOpen" />{t("文件夹")}</button>
        <button type="button" className="btn" disabled={picking} onClick={() => patch({ bundle: emptyBundle() })}><Ic name="disk" />{t("资料包")}</button>
        {paths.length > 1 && <button type="button" className="btn btn--plain" disabled={picking} onClick={() => composer.setPaths([])}>{t("清空附件")}</button>}
      </div>
      {batches > 1 && <p className="group-foot">{t("资料包单独发送，共 {n} 批", { n: batches })}</p>}
      {problem && <p className="state-bad" role="alert">{t(problem)}</p>}
      <div className="confirm-actions draft-submit">
        <div className="picked-info" role="status">
          {scanning ? <><Spinner />{t("正在检查…")} {scanStatus?.files_found ?? ""}</> : <>
            <strong title={targetName}>{targetName ? t("发给 {name}", { name: targetName }) : t("选择接收设备")}</strong>
            {count > 0 && !scanFailed && <span>{t("{n} 项", { n: count })} · {fmt(size)}</span>}
          </>}
          {scanning && scanStatus?.current_path && <span title={scanStatus.current_path}>{scanStatus.current_path}</span>}
        </div>
        <button className="btn btn--plain" type="button" disabled={picking} onClick={composer.discard}>{t("取消")}</button>
        {scanFailed ? <button className="btn btn--primary" type="button" onClick={composer.retry}>{t("重试")}</button>
          : <button className="btn btn--primary" type="button" disabled={!valid} onClick={() => void submit()}>
            {t(willQueue ? "加入队列" : "发送")} <kbd>{keyLabel("Enter")}</kbd>
          </button>}
      </div>
    </SendDialog>
  );
}
