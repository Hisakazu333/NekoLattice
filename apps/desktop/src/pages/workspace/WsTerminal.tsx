/* 远程终端面板：照原型 wsPage() 里的 .term。始终深色；命令行前面是提示符，回车发给对方 shell。 */
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { Ic } from "../../ui/icons";
import type { Terminal } from "./useTerminal";
import type { Translate } from "./types";
import { promptFor, shellName } from "./utils";

export function WsTerminal({ term, deviceName, rootLabel, cwd, t, onHide }: {
  term: Terminal;
  deviceName: string;
  rootLabel: string;
  /** 重新连接时 shell 从这个目录开始 */
  cwd: string;
  t: Translate;
  onHide: () => void;
}) {
  const [value, setValue] = useState("");
  const bodyRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const shellLabel = term.session?.shell_label;
  const ps = promptFor(shellLabel, rootLabel);

  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (body) body.scrollTop = body.scrollHeight;
  }, [term.lines, term.starting, term.session]);

  useEffect(() => {
    if (term.session) inputRef.current?.focus();
  }, [term.session]);

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    term.send(value);
    setValue("");
  };

  return (
    <section className="term" aria-label={t("{name} 上的远程终端", { name: deviceName })}>
      <header className="term-h">
        <span className="term-tab"><Ic name="terminal" size="sm" />{deviceName} — {shellName(shellLabel)} — {rootLabel}</span>
        <span className="term-warn"><Ic name="alert" size="xs" />{t("命令在 {name} 上以对方登录账户的身份执行", { name: deviceName })}</span>
        <span className="term-sp" />
        {!term.session && !term.starting && (
          <button type="button" className="btn btn--plain" disabled={!term.online} onClick={() => void term.start(cwd)}>{t("重新连接")}</button>
        )}
        <button type="button" className="btn btn--plain" onClick={() => { term.clear(); inputRef.current?.focus(); }}>{t("清屏")}</button>
        <button type="button" className="btn btn--plain btn--icon" aria-label={t("收起终端")} onClick={onHide}><Ic name="x" size="sm" /></button>
      </header>
      <div className="term-body" ref={bodyRef}>
        {term.lines.map((line) => (line.t === "cmd"
          ? <div key={line.id} className="tl-cmd"><span className="ps">{ps}</span> {line.s}</div>
          : <div key={line.id} className={`tl-${line.t}`}>{line.s}</div>))}
        {term.starting && <div className="tl-sys">{t("正在连接 {name}…", { name: deviceName })}</div>}
        {term.session && (
          <label className="term-in">
            <span className="ps">{ps}</span>
            <input
              ref={inputRef}
              value={value}
              onChange={(event) => setValue(event.target.value)}
              onKeyDown={onKeyDown}
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              aria-label={t("在 {name} 上输入命令", { name: deviceName })}
            />
          </label>
        )}
      </div>
    </section>
  );
}
