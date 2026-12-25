import { useCallback, useEffect, useRef, useState } from "react";
import { invokeCommand } from "../../tauri";
import type { RequestReceipt } from "../../shell/workspaceAccess";
import type { TerminalPoll, TerminalSession } from "./types";
import { errText } from "./utils";

type Claim = ({ kind: "terminal_started" } & TerminalSession) | ({ kind: "pending" } & RequestReceipt);
interface Ticket { deviceId: string; grantId: string; requestId?: string; sessionId?: string }
type View = { phase: "idle" | "waiting" | "open" | "closed"; error?: string };
const wait = (ms: number) => new Promise<void>(resolve => window.setTimeout(resolve, ms));

async function release(ticket: Ticket) {
  const { deviceId, grantId, requestId, sessionId } = ticket;
  if (sessionId) await invokeCommand("remote_access_close_terminal", { deviceId, grantId, sessionId });
  else if (requestId) await invokeCommand("remote_access_cancel_request", { deviceId, requestId });
}

/** Only the latest explicit click can own a PTY. Late approvals are closed even
 * if the caller has navigated away or the target issued a new grant. */
export function useTerminal(deviceId: string, grantId: string | undefined, online: boolean) {
  const [view, setView] = useState<View>({ phase: "idle" });
  const live = useRef<Ticket | null>(null);
  const display = useRef<((bytes: Uint8Array) => void) | null>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());

  const close = useCallback(() => {
    const ticket = live.current;
    live.current = null;
    if (ticket) void release(ticket).catch(() => undefined);
    setView({ phase: "idle" });
  }, []);

  const ended = useCallback((ticket: Ticket, error?: string) => {
    if (ticket !== live.current) return;
    close();
    setView({ phase: "closed", error });
  }, [close]);

  useEffect(() => {
    if (!online && live.current) ended(live.current, "已断开");
  }, [online, ended]);
  useEffect(() => () => {
    const ticket = live.current;
    live.current = null;
    if (ticket) void release(ticket).catch(() => undefined);
  }, [deviceId, grantId]);

  const start = useCallback(async () => {
    if (!online || !grantId || live.current) return;
    const ticket: Ticket = { deviceId, grantId };
    live.current = ticket;
    queue.current = Promise.resolve();
    setView({ phase: "waiting" });
    try {
      const receipt = await invokeCommand<RequestReceipt>("remote_access_start_terminal", { deviceId, grantId });
      ticket.requestId = receipt.request_id;
      if (live.current !== ticket) { await release(ticket); return; }
      const until = Date.now() + 80_000;
      while (live.current === ticket) {
        if (Date.now() >= until) throw new Error("申请已被拒绝、取消或已过期");
        const reply = await invokeCommand<Claim>("remote_access_claim_terminal", {
          deviceId, grantId, requestId: ticket.requestId
        });
        if (reply.kind === "terminal_started") {
          ticket.sessionId = reply.session_id;
          if (ticket !== live.current) { await release(ticket); return; }
          setView({ phase: "open" });
          break;
        }
        await wait(650);
      }
      while (ticket === live.current && ticket.sessionId) {
        // The terminal renderer may still be loading its font/module.
        if (!display.current) { await wait(30); continue; }
        const result = await invokeCommand<TerminalPoll>("remote_access_poll_terminal", {
          deviceId, grantId, sessionId: ticket.sessionId
        });
        if (ticket !== live.current) return;
        if (result.dropped_bytes) throw new Error("终端输出过快，连接已关闭");
        for (const chunk of result.chunks) display.current?.(Uint8Array.from(chunk.bytes));
        if (result.exited) { ended(ticket); return; }
        if (result.chunks.length === 0) await wait(110);
      }
    } catch (cause) { ended(ticket, errText(cause)); }
  }, [deviceId, grantId, online, ended]);

  const transmit = useCallback((payload: { input: string } | { cols: number; rows: number }) => {
    const current = live.current;
    if (!current?.sessionId) return;
    // TCP handshakes can finish out of order. Queue keystrokes and resize operations.
    queue.current = queue.current.then(async () => {
      if (current !== live.current) return;
      await invokeCommand("input" in payload ? "remote_access_terminal_input" : "remote_access_resize_terminal", {
        deviceId: current.deviceId, grantId: current.grantId, sessionId: current.sessionId, ...payload
      });
    }).catch(error => ended(current, errText(error)));
  }, [ended]);

  return { ...view, display, transmit, close, start };
}

export type TerminalControl = ReturnType<typeof useTerminal>;
