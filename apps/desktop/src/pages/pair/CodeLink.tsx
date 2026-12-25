/* 用收件码连：对方不在附近、或者不想配对时，把对方的收件码贴进来就能发一次。
   贴进来先认出是谁、走不走中继，再拨过去；画面上的每一段都对应宿主报的真实阶段。 */
import { useEffect, useRef, useState } from "react";
import { useAppContext } from "../../context/AppContext";
import { copyTextToClipboard, errorMessage } from "../../context/helpers";
import type { SendOutcome } from "../../context/send";
import { artFor, crossMode, isActiveTransfer } from "../../shell/model";
import { useNav } from "../../shell/nav";
import { invokeCommand } from "../../tauri";
import { progressPercent } from "../../transferProgress";
import type { TransferStatusDto } from "../../types";
import type { FieldMode } from "../../ui/pixelField";
import { Ic } from "../../ui/icons";
import { cx } from "../../ui/lattice";
import type { StagePeer } from "../link/LinkStage";
import { Panel } from "../link/panels";
import type { Ticket } from "./ticket";
import { useValidatedTicket } from "./useValidatedTicket";

export interface CodeLink {
  text: string;
  setText: (text: string) => void;
  ticket: Ticket | null;
  /** 贴的是这台电脑自己的码 */
  own: boolean;
  checking: boolean;
  problem: string | null;
  picking: boolean;
  outcome: SendOutcome | "going" | null;
  moving: TransferStatusDto | null;
  peer: StagePeer | null;
  mode: FieldMode;
  pct: number;
  send: () => Promise<void>;
}

const FLOWING = new Set(["transferring", "verifying"]);

export function useCodeLink(): CodeLink {
  const ctx = useAppContext();
  const { t } = ctx;
  const [text, setInput] = useState("");
  const [outcome, setOutcome] = useState<CodeLink["outcome"]>(null);
  const { ticket, own, checking, problem } = useValidatedTicket(text, ctx.snapshot?.device_identity.device_id);
  const [picking, setPicking] = useState(false);
  const selecting = useRef(false);
  const liveText = useRef(text);
  useEffect(() => {
    liveText.current = text;
    return () => { liveText.current = ""; };
  }, [text]);
  const moving = outcome === "going" && isActiveTransfer(ctx.sendTransferStatus) ? ctx.sendTransferStatus : null;
  const flowing = moving !== null && FLOWING.has(moving.phase);

  const send = async () => {
    if (!ticket || selecting.current || outcome === "going") return;
    selecting.current = true;
    setPicking(true);
    try {
      const paths = await invokeCommand<string[]>("select_send_files", { title: t("选择要发送的文件") });
      if (!paths.length || liveText.current !== text) return;
      setOutcome("going");
      setOutcome(await ctx.sendPathsToCode(text, paths));
    } catch (error) {
      setOutcome(null);
      ctx.setError(errorMessage(error));
    } finally {
      selecting.current = false;
      setPicking(false);
    }
  };

  return {
    text, ticket, own, outcome, moving, send, checking, problem, picking,
    setText: (next) => { setInput(next); setOutcome(null); },
    peer: ticket && { name: ticket.name ?? t("对方的设备"), art: artFor(ticket.platform ?? "") },
    mode: !ticket ? "key" : outcome === "going" ? (flowing ? "send" : "dial") : outcome === "succeeded" ? "done" : "found",
    pct: flowing ? progressPercent(moving) : 0
  };
}

export function CodePanel({ link }: { link: CodeLink }) {
  const ctx = useAppContext();
  const { t } = ctx;
  const { ticket, outcome, moving } = link;
  if (!ticket) return <CodeEntry link={link} />;

  const name = ticket.name ?? t("对方的设备");
  if (outcome === "going") {
    const title = moving?.phase === "awaiting_approval" ? t("等 {name} 点接收", { name })
      : link.mode === "send" ? moving?.root_name?.trim() || t("文件") : t("正在连 {name}…", { name });
    return (
      <Panel title={title}>
        <button type="button" className="btn lg" disabled={ctx.busy === "cancel-transfer"} onClick={() => void ctx.cancelCurrentTransfer("send")}>{t("取消")}</button>
      </Panel>
    );
  }
  const title = outcome === "succeeded" ? t("{name} 收到了", { name })
    : outcome === "failed" ? t("没连上，再试一次")
      : outcome === "queued" ? t("前面还有在发的，已经排上队") : t("发给 {name}", { name });
  return (
    <>
      <Panel title={title}>
        <button type="button" className="btn btn--primary lg" disabled={link.picking} onClick={() => void link.send()}>{t(outcome === "succeeded" ? "再发一个…" : "选择文件…")}</button>
        <button type="button" className="btn lg" disabled={link.picking} onClick={() => link.setText("")}>{t("换个收件码")}</button>
      </Panel>
      <RouteNotice ticket={ticket} />
    </>
  );
}

export function RouteNotice({ ticket }: { ticket: Ticket }) {
  const { t } = useAppContext();
  return (
    <>
      {ticket.way === "wan" && <p className="gd-foot"><Ic name="lock" size="xs" />{ticket.relay ? t("打不通直连时走 n0 中继：它只转发密文，但看得到 IP 和连接时间。") : t("仅直连，不经过中继。")}</p>}
    </>
  );
}

function CodeEntry({ link }: { link: CodeLink }) {
  const { t } = useAppContext();
  const wrong = link.own ? t("这是你自己的收件码") : link.problem ? t(link.problem)
    : link.text.trim() && !link.checking ? t("这不是收件码") : null;
  return (
    <>
      <h1>{t("贴上对方的收件码")}</h1>
      <input
        className={cx("gd-code", "mono", wrong && "is-bad")}
        aria-label={t("对方的收件码")}
        aria-invalid={wrong !== null}
        placeholder="nekodrop-v1;…"
        spellCheck={false}
        autoComplete="off"
        autoFocus
        value={link.text}
        onChange={(event) => link.setText(event.currentTarget.value)}
      />
      {link.checking ? <p className="gd-foot" role="status">{t("正在检查…")}</p> : <p className="gd-foot is-bad" role="alert">{wrong}</p>}
      <MyCode />
    </>
  );
}

/** 反过来让对方发给你：把自己的收件码复制给对方 */
function MyCode() {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const session = ctx.receiveSession;
  const wan = session?.irohConnectionCode;
  const off = crossMode(ctx.snapshot?.iroh_receive_mode) === "off";
  const copyWan = () => {
    if (!wan) return;
    copyTextToClipboard(wan)
      .then(() => nav.toast(t("已复制跨网收件码")))
      .catch((error) => ctx.setError(errorMessage(error)));
  };
  return (
    <div className="gd-mine" role="group" aria-label={t("我的收件码")}>
      <span>{t("我的收件码")}</span>
      <button type="button" className="btn" disabled={!session?.connection_code} onClick={() => void ctx.copyConnectionCode()}><Ic name="copy" size="sm" />{t("局域网")}</button>
      {off
        ? <button type="button" className="btn btn--plain" onClick={() => nav.openPrefs("network")}>{t("打开跨网…")}</button>
        : <button type="button" className="btn" disabled={!wan} onClick={copyWan}><Ic name="copy" size="sm" />{t("跨网")}</button>}
    </div>
  );
}
