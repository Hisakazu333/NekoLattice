/* 设置 · 网络与连接：照原型 PANE_BODY.network，只放宿主真能改的。
   端口、跨网收件写宿主配置；收件开着时改了会静默重开收件让它马上生效，正在收东西时不让改。
   连接诊断调宿主的收件端口诊断（只查本机端口和局域网地址，不连外网）。
   跨网收件选「经中继」时必须保留「IP 和连接时间对 n0 公共中继可见」的披露。 */
import { useState } from "react";
import { useAppContext } from "../context/AppContext";
import { toggleReceive } from "../shell/actions";
import { crossMode, type CrossMode } from "../shell/model";
import { Spinner } from "../ui/icons";
import { Group, Row, Seg } from "../ui/lattice";
import { CodeBox, OkRow, crossNote } from "./parts";

type LimitChoice = "none" | "10" | "50" | "custom";
const LIMIT_KBPS: Record<Exclude<LimitChoice, "custom">, number> = { none: 0, "10": 10 * 1024, "50": 50 * 1024 };

function limitChoice(kbps: number | undefined): LimitChoice {
  if (!kbps) return "none";
  if (kbps === LIMIT_KBPS["10"]) return "10";
  if (kbps === LIMIT_KBPS["50"]) return "50";
  return "custom";
}

function DiagGroup() {
  const ctx = useAppContext();
  const { t } = ctx;
  const [running, setRunning] = useState(false);
  const diag = ctx.receiveDiagnostics;

  const run = async () => {
    setRunning(true);
    try { await ctx.refreshReceiveState({ includeDiagnostics: true }); } finally { setRunning(false); }
  };
  const side = diag && !running
    ? <button type="button" className="btn btn--plain" onClick={() => void run()}>{t("重新检查")}</button>
    : undefined;

  let body;
  if (running) {
    body = (
      <div className="row">
        <div className="row-lead"><Spinner /><div className="row-main"><strong>{t("正在检查…")}</strong></div></div>
      </div>
    );
  } else if (!diag) {
    body = <Row title={t("检查这台电脑能不能收到文件")}><button type="button" className="btn" onClick={() => void run()}>{t("开始检查")}</button></Row>;
  } else {
    const ok = diag.phase === "listening";
    body = (
      <>
        {ok
          ? <OkRow title={t("收件端口")} sub={<span className="mono">{`${diag.advertised_host ?? ""}:${diag.port ?? ""}`}</span>} />
          : <Row title={t("收件端口")} sub={t(diag.message)} />}
        {diag.lan_ips.length
          ? <OkRow title={t("局域网地址")} sub={<span className="mono">{diag.lan_ips.join(" · ")}</span>} />
          : <Row title={t("局域网地址")} sub={t("没找到可用的局域网地址")} />}
        {!ok && diag.checks.map((check) => <Row key={check} title={t(check)} />)}
      </>
    );
  }
  return <Group title={t("连接诊断")} side={side} foot={t("只检查这台电脑，不连外网。")}>{body}</Group>;
}

export function NetworkPane() {
  const ctx = useAppContext();
  const { t } = ctx;
  const session = ctx.receiveSession;
  const cross: CrossMode = crossMode(ctx.snapshot?.iroh_receive_mode);
  const kbps = ctx.snapshot?.send_limit_kbps;
  const limit = limitChoice(kbps);
  const busy = ctx.busy !== null;
  const locked = ctx.receiveInFlight;
  const crossItems: ReadonlyArray<readonly [CrossMode, string]> = [["off", t("关闭")], ["direct", t("直连")], ["relay", t("经中继")]];
  const limitItems: ReadonlyArray<readonly [LimitChoice, string]> = [["none", t("不限")], ["10", "10 MB/s"], ["50", "50 MB/s"]];
  const savedPort = String(ctx.snapshot?.receive_port ?? "");

  return (
    <>
      <Group title={t("局域网")} foot={locked ? t("正在接收，收完再改端口和跨网收件。") : undefined}>
        <Row title={t("端口")} sub={session ? t("改了会重新打开收件") : undefined}>
          <label>
            <span className="sr">{t("端口")}</span>
            <input
              className="input"
              inputMode="numeric"
              maxLength={5}
              value={ctx.bindPort}
              disabled={locked || busy || !ctx.snapshot}
              onChange={(event) => ctx.setBindPort(event.target.value.replace(/\D/g, ""))}
              onBlur={() => void ctx.saveReceivePort()}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.currentTarget.blur();
                if (event.key === "Escape" && ctx.bindPort !== savedPort) {
                  event.stopPropagation();
                  ctx.setBindPort(savedPort);
                }
              }}
            />
          </label>
        </Row>
        {session?.connection_code
          ? <CodeBox title={t("局域网收件码")} code={session.connection_code} done="已复制局域网收件码" />
          : (
            <Row title={t("局域网收件码")} sub={t("打开收件后才有")}>
              <button type="button" className="btn" disabled={busy} onClick={() => void toggleReceive(ctx)}>{t("打开收件")}</button>
            </Row>
          )}
      </Group>
      <Group title={t("跨网收件")} foot={t(crossNote(cross))}>
        <Row title={t("不在同一个网络时")}>
          <Seg label={t("跨网收件")} items={crossItems} value={cross} disabled={busy || locked} onChange={(next) => void ctx.updateIrohReceiveMode(next)} />
        </Row>
        {cross !== "off" && (session?.irohConnectionCode
          ? <CodeBox title={t("跨网收件码")} code={session.irohConnectionCode} done="已复制跨网收件码" />
          : <Row title={t("跨网收件码")} sub={session ? t("跨网收件没有启动成功，关掉收件再打开试试") : t("打开收件后才有")} />)}
      </Group>
      <Group title={t("速度")}>
        <Row title={t("发送限速")} sub={limit === "custom" ? t("当前 {kbps} KB/s", { kbps: kbps ?? 0 }) : undefined}>
          <Seg label={t("发送限速")} items={limitItems} value={limit} disabled={busy} onChange={(next) => { if (next !== "custom") void ctx.saveSendLimit(LIMIT_KBPS[next]); }} />
        </Row>
      </Group>
      <DiagGroup />
    </>
  );
}
