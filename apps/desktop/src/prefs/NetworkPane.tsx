/* 设置 · 网络与连接：只放宿主真能改的。
   「让附近的设备发现这台电脑」控制局域网广播（宿主 set_discovery_enabled，两秒内生效）。
   端口、跨网收件写宿主配置；收件开着时改了会静默重开收件让它马上生效，正在收东西时不让改。
   收件码不在这里重复：要用收件码互发去「配对新设备」页。
   连接诊断调宿主的收件端口诊断（只查本机端口和局域网地址，不连外网）。
   跨网收件选「经中继」时必须保留「IP 和连接时间对 n0 公共中继可见」的披露。 */
import { errorMessage } from "../context/helpers";
import { parseSendLimit } from "../context/networkInput";
import { useState } from "react";
import { useAppContext } from "../context/AppContext";
import { crossMode, type CrossMode } from "../shell/model";
import { Spinner } from "../ui/icons";
import { Group, Row, Seg, Switch } from "../ui/lattice";
import { OkRow, crossNote } from "./parts";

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
    try { await ctx.refreshReceiveState({ includeDiagnostics: true }); }
    catch (error) { ctx.setError(errorMessage(error)); }
    finally { setRunning(false); }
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

export function CrossGroup() {
  const ctx = useAppContext();
  const { t, receiveSession: session, receiveInFlight: locked } = ctx;
  const busy = ctx.busy !== null;
  const cross: CrossMode = crossMode(ctx.snapshot?.iroh_receive_mode);
  const crossItems: ReadonlyArray<readonly [CrossMode, string]> = [["off", t("关")], ["direct", t("直连")], ["relay", t("经中继")]];
  return (
    <Group title={t("跨网收件")} foot={t(crossNote(cross))}>
      <Row
        title={t("不在同一个网络时")}
        sub={cross !== "off" && session && !session.irohConnectionCode ? t("跨网收件没有启动成功，关掉收件再打开试试") : undefined}
      >
        <Seg label={t("跨网收件")} items={crossItems} value={cross} disabled={busy || locked || !ctx.snapshot} onChange={(next) => void ctx.updateIrohReceiveMode(next)} />
      </Row>
    </Group>
  );
}

export function LimitGroup() {
  const ctx = useAppContext();
  const { t } = ctx;
  const busy = ctx.busy !== null;
  const kbps = ctx.snapshot?.send_limit_kbps;
  const limit = limitChoice(kbps);
  const [editing, setEditing] = useState(false);
  const original = String(kbps ?? 0);
  const invalid = parseSendLimit(ctx.sendLimitInput) === null;
  const resetLimit = () => {
    ctx.setSendLimitInput(original);
    setEditing(false);
  };
  const changeLimit = async (next: LimitChoice) => {
    if (next === "custom") {
      ctx.setSendLimitInput(original);
      setEditing(true);
    } else if (await ctx.saveSendLimit(LIMIT_KBPS[next])) setEditing(false);
  };
  const limitItems: ReadonlyArray<readonly [LimitChoice, string]> = [["none", t("不限")], ["10", "10 MB/s"], ["50", "50 MB/s"], ["custom", t("自定义")]];
  return (
    <Group title={t("速度")}>
      <Row title={t("发送限速")} className="limit-row" sub={limit === "custom" ? t("当前 {kbps} KB/s", { kbps: kbps ?? 0 }) : undefined}>
        <Seg label={t("发送限速")} items={limitItems} value={editing ? "custom" : limit} disabled={busy || !ctx.snapshot} onChange={(next) => void changeLimit(next)} />
      </Row>
      {(editing || limit === "custom") && (
        <form className="row limit-row" onSubmit={event => {
          event.preventDefault();
          if (!busy && !invalid) void ctx.saveSendLimit().then(ok => { if (ok) setEditing(false); });
        }}>
          <label className="limit-input">
            <input className="input" inputMode="numeric" aria-label={t("发送限速") + " (KB/s)"}
              autoFocus={editing} disabled={busy} value={ctx.sendLimitInput} aria-invalid={invalid}
              onFocus={event => event.target.select()}
              onChange={event => ctx.setSendLimitInput(event.target.value)}
              onKeyDown={event => {
                if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
                event.stopPropagation();
                resetLimit();
              }} /> KB/s
          </label>
          {invalid && <span className="state-bad" role="alert">{t("限速需为 0-1000000 KB/s（0 = 不限）")}</span>}
          <div className="confirm-actions">
            <button className="btn btn--plain" type="button" onClick={resetLimit} disabled={busy || (!editing && original === ctx.sendLimitInput)}>{t("取消")}</button>
            <button className="btn btn--primary" type="submit" disabled={busy || invalid || original === ctx.sendLimitInput}>{t("保存")}</button>
          </div>
        </form>
      )}
    </Group>
  );
}

export function NetworkPane() {
  const ctx = useAppContext();
  const { t } = ctx;
  const session = ctx.receiveSession;
  const busy = ctx.busy !== null;
  const locked = ctx.receiveInFlight;
  const savedPort = String(ctx.snapshot?.receive_port ?? "");

  const visible = ctx.snapshot?.discovery_enabled ?? true;

  return (
    <>
      <Group
        title={t("局域网")}
        foot={locked ? t("正在接收，收完再改端口和跨网收件。") : visible ? undefined : t("关掉后，没配对的设备找不到这台电脑；已经配对的设备还能按记住的地址发过来。")}
      >
        <Row title={t("让附近的设备发现这台电脑")} sub={t("同一个网络里的设备会在「附近」看到它")}>
          <Switch on={visible} label={t("让附近的设备发现这台电脑")} disabled={busy || !ctx.snapshot} onChange={(next) => void ctx.updateDiscoveryEnabled(next)} />
        </Row>
        <Row title={t("端口")} sub={session ? t("改了会重新打开收件") : undefined}>
          <label>
            <span className="sr">{t("端口")}</span>
            <input
              className="input"
              inputMode="numeric"
              value={ctx.bindPort}
              disabled={locked || busy || !ctx.snapshot}
              onChange={(event) => ctx.setBindPort(event.target.value)}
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
      </Group>
      <CrossGroup />
      <LimitGroup />
      <DiagGroup />
    </>
  );
}
