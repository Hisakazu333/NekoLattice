import { useEffect, useRef, useState } from "react";
import type { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import { Ic } from "../../ui/icons";
import type { Translate } from "./types";
import type { TerminalControl } from "./useTerminal";

interface Props { term: TerminalControl; deviceName: string; t: Translate }

export function WsTerminal({ term, deviceName, t }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const emulator = useRef<Terminal | null>(null);
  const [expanded, setExpanded] = useState(false);
  const { phase, transmit, display, close } = term;

  useEffect(() => {
    const node = container.current;
    if (phase !== "open" || !node) return;
    let disposed = false;
    let observer: ResizeObserver | undefined;
    let resizeFrame = 0;
    void Promise.all([import("@xterm/xterm"), import("@xterm/addon-fit")]).then(([{ Terminal }, { FitAddon }]) => {
      if (disposed) return;
      const tty = new Terminal({
        fontSize: 13, fontFamily: getComputedStyle(node).fontFamily, scrollback: 1500,
        theme: { background: "#12151A" }, allowProposedApi: false, allowTransparency: false,
        linkHandler: { activate: () => undefined }
      });
      emulator.current = tty;
      const fit = new FitAddon();
      tty.loadAddon(fit);
      tty.open(node);
      // Peer-controlled OSC sequences must never open links or touch the local clipboard.
      for (const code of [8, 52]) tty.parser.registerOscHandler(code, () => true);
      tty.onData(input => transmit({ input }));
      tty.onResize(({ cols, rows }) => transmit({ cols, rows }));
      display.current = bytes => tty.write(bytes);
      const resize = () => { if (node.clientWidth && node.clientHeight) fit.fit(); };
      observer = new ResizeObserver(() => {
        window.cancelAnimationFrame(resizeFrame);
        resizeFrame = window.requestAnimationFrame(() => { if (!disposed) resize(); });
      });
      observer.observe(node);
      resize();
      transmit({ cols: tty.cols, rows: tty.rows });
      tty.focus();
    }).catch(() => { if (!disposed) close(); });
    return () => {
      disposed = true;
      observer?.disconnect();
      window.cancelAnimationFrame(resizeFrame);
      display.current = null;
      emulator.current?.dispose();
      emulator.current = null;
    };
  }, [phase, display, transmit, close]);

  return (
    <section className={expanded ? "term is-expanded" : "term"} aria-label={t("{name} 上的远程终端", { name: deviceName })}>
      <header className="term-h">
        <span className="term-tab"><Ic name="terminal" />{t("隔离终端")}</span>
        <span className="term-warn">{t("无外网 · 不挂载本机文件")}</span>
        <span className="term-sp" />
        {phase === "open" && <>
          <button className="btn btn--plain" onClick={() => { emulator.current?.clear(); emulator.current?.focus(); }}>{t("清屏")}</button>
          <button className="btn btn--plain" onClick={() => setExpanded(!expanded)}>{t(expanded ? "收起" : "展开")}</button>
        </>}
        <button className="btn btn--plain" onClick={close}>{t(phase === "waiting" ? "取消申请" : phase === "open" ? "断开终端" : "关闭")}</button>
      </header>
      {phase === "open" ? <div className="term-viewport" ref={container} /> :
        <div className="term-status" role="status">
          {phase === "waiting" && <span className="wire is-wait" aria-hidden="true"><i /><i /><i /><i /><i /></span>}
          {phase === "waiting" ? t("等待 {name} 批准", { name: deviceName }) : t(term.error || "已断开")}
          {phase === "closed" && <button className="btn btn--plain" onClick={() => void term.start()}>{t("重新连接")}</button>}
        </div>}
    </section>
  );
}
