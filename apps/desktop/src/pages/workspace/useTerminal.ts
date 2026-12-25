/* 远程终端：在对方电脑上开一个 shell，每 400ms 取一次输出，回车把这一行发过去。
   页面离开、断开或卸载时关掉对方的 shell；对方没开放终端时交给页面换成「终端未开放」。 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { invokeCommand } from "../../tauri";
import type { TermLine, TerminalPoll, TerminalSession, Translate } from "./types";
import { TERMINAL_DISABLED, appendLine, cleanOutput, errText } from "./utils";

interface Options {
  deviceId: string;
  deviceName: string;
  online: boolean;
  t: Translate;
  /** shell 自己退出了（比如输入 exit） */
  onExit: (code: number | null) => void;
  /** 对方没有允许远程终端 */
  onDisabled: () => void;
}

/** 连续这么多次取不到输出，就当连接断了 */
const MAX_POLL_FAILURES = 5;

export function useTerminal({ deviceId, deviceName, online, t, onExit, onDisabled }: Options) {
  const [lines, setLines] = useState<TermLine[]>([]);
  const [session, setSession] = useState<TerminalSession | null>(null);
  const [starting, setStarting] = useState(false);
  const sessionRef = useRef<TerminalSession | null>(null);
  const startingRef = useRef(false);
  const alive = useRef(true);
  const generation = useRef(0);
  const onlineRef = useRef(online);
  const seq = useRef(0);
  const decoders = useRef(new Map<"stdout" | "stderr", TextDecoder>());
  const dropped = useRef(0);
  const inputChain = useRef<Promise<void>>(Promise.resolve());
  const latest = useRef({ t, onExit, onDisabled });
  useEffect(() => { latest.current = { t, onExit, onDisabled }; }, [t, onExit, onDisabled]);

  const push = useCallback((kind: TermLine["t"], s: string) => {
    if (!s && kind !== "cmd") return;
    seq.current += 1;
    const line: TermLine = { id: seq.current, t: kind, s };
    setLines((list) => appendLine(list, line));
  }, []);

  const closeRemote = useCallback((sessionId: string) => {
    void invokeCommand<void>("remote_access_close_terminal", { deviceId, sessionId }).catch(() => undefined);
  }, [deviceId]);

  const drop = useCallback(() => {
    generation.current++;
    startingRef.current = false;
    setStarting(false);
    inputChain.current = Promise.resolve();
    const current = sessionRef.current;
    sessionRef.current = null;
    setSession(null);
    if (current) closeRemote(current.session_id);
  }, [closeRemote]);

  useLayoutEffect(() => {
    onlineRef.current = online;
    if (!online) drop();
  }, [drop, online]);

  useLayoutEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      generation.current++;
      const current = sessionRef.current;
      sessionRef.current = null;
      if (current) closeRemote(current.session_id);
    };
  }, [closeRemote]);

  const start = useCallback(async (cwd: string) => {
    if (!onlineRef.current || sessionRef.current || startingRef.current) return;
    const id = ++generation.current;
    startingRef.current = true;
    setStarting(true);
    decoders.current.clear();
    dropped.current = 0;
    try {
      const next = await invokeCommand<TerminalSession>("remote_access_start_terminal", { deviceId, cwd });
      if (!alive.current || id !== generation.current) { closeRemote(next.session_id); return; }
      sessionRef.current = next;
      setSession(next);
      push("sys", latest.current.t("已连接到 {name} · 局域网 · 会话端到端加密", { name: deviceName }));
      push("sys", `${next.shell_label} · ${next.cwd}`);
    } catch (cause) {
      if (!alive.current || id !== generation.current) return;
      const message = errText(cause);
      if (message.includes(TERMINAL_DISABLED)) { latest.current.onDisabled(); return; }
      push("err", latest.current.t(message));
    } finally {
      if (alive.current && id === generation.current) {
        startingRef.current = false;
        setStarting(false);
      }
    }
  }, [closeRemote, deviceId, deviceName, push]);

  const sessionId = session?.session_id;
  useEffect(() => {
    if (!online || !sessionId) return;
    const id = generation.current;
    let active = true;
    let timer: number | undefined;
    let failures = 0;
    let lastError = "";
    const decode = (chunks: TerminalPoll["chunks"]) => {
      let text = "";
      for (const chunk of chunks) {
        let decoder = decoders.current.get(chunk.stream);
        if (!decoder) {
          decoder = new TextDecoder("utf-8");
          decoders.current.set(chunk.stream, decoder);
        }
        text += decoder.decode(Uint8Array.from(chunk.bytes), { stream: true });
      }
      return text;
    };
    const poll = async () => {
      if (!active || id !== generation.current) return;
      try {
        const result = await invokeCommand<TerminalPoll>("remote_access_poll_terminal", { deviceId, sessionId });
        if (!active || id !== generation.current) return;
        failures = 0;
        lastError = "";
        push("out", cleanOutput(decode(result.chunks)));
        if (result.dropped_bytes > dropped.current) {
          push("sys", latest.current.t("输出太多，丢弃了 {n} 字节", { n: result.dropped_bytes - dropped.current }));
          dropped.current = result.dropped_bytes;
        }
        if (result.exited) {
          let rest = "";
          for (const decoder of decoders.current.values()) rest += decoder.decode();
          decoders.current.clear();
          push("out", cleanOutput(rest));
          const code = result.exit_code ?? latest.current.t("未知");
          push("sys", latest.current.t("shell 已退出，状态码 {code}", { code }));
          drop();
          latest.current.onExit(result.exit_code);
          return;
        }
      } catch (cause) {
        if (!active || id !== generation.current) return;
        failures += 1;
        const message = errText(cause);
        if (message !== lastError) push("err", latest.current.t(message));
        lastError = message;
        if (failures >= MAX_POLL_FAILURES) {
          push("sys", latest.current.t("和 {name} 的终端连接断了", { name: deviceName }));
          drop();
          return;
        }
      }
      if (active) timer = window.setTimeout(() => void poll(), failures ? 1500 : 400);
    };
    void poll();
    return () => {
      active = false;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [deviceId, deviceName, drop, online, push, sessionId]);

  /** 回车：把这一行发给对方 shell；clear 和原型一样只清这边的屏 */
  const send = useCallback((raw: string) => {
    const current = sessionRef.current;
    if (!current || !onlineRef.current) return;
    if (raw.trim() === "clear") { setLines([]); return; }
    push("cmd", raw);
    inputChain.current = inputChain.current.then(async () => {
      if (!alive.current || !onlineRef.current || sessionRef.current !== current) return;
      try {
        await invokeCommand<void>("remote_access_terminal_input", {
          deviceId,
          sessionId: current.session_id,
          input: `${raw}\n`
        });
      } catch (cause) {
        if (alive.current && sessionRef.current === current) push("err", latest.current.t(errText(cause)));
      }
    });
  }, [deviceId, push]);

  return {
    lines,
    online,
    session,
    starting,
    start,
    send,
    close: drop,
    clear: () => setLines([])
  };
}

export type Terminal = ReturnType<typeof useTerminal>;
