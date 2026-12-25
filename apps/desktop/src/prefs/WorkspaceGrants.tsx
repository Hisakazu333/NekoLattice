import { useEffect, useState } from "react";
import { useAppContext } from "../context/AppContext";
import { useAccessDecision } from "../shell/AccessNotice";
import { type HostShare } from "../shell/hostShare";
import { grantFor, LEVELS, LIFETIMES, levelLabel, lifetimeLabel, type AccessLevel, type Lifetime, type PendingRequest } from "../shell/workspaceAccess";
import type { TrustedDeviceDto } from "../types";
import { Group, Row, Seg } from "../ui/lattice";

interface Props { host: HostShare; busy: boolean }

function Countdown({ end }: { end: number }) {
  const { t } = useAppContext();
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => tick(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return <span className="mono">{t("{n} 秒", { n: Math.max(0, Math.ceil((end - now) / 1000)) })}</span>;
}

export function WorkspaceRequests({ host, busy }: Props) {
  const { trustedDevices, t } = useAppContext();
  const decide = useAccessDecision();
  if (!host.pending.length && !host.sessions.length) return null;
  return (
    <Group title={t("访问申请")}>
      {host.sessions.map(s => (
        <Row key={s.session_id} title={<bdi>{s.name}</bdi>} sub={t(s.ready ? "正在使用隔离终端" : "正在连接隔离终端…")}>
          <button className="btn btn--danger" disabled={busy}
            onClick={() => void decide({ action: "disconnect", session_id: s.session_id })}>{t("断开")}</button>
        </Row>
      ))}
      {host.pending.map(r => {
        const device = trustedDevices.find(d => d.device_id === r.device_id && d.public_key_fingerprint === r.fingerprint && d.paired_at_ms === r.paired_at_ms);
        if (device && !r.grant_id) {
          return <GrantRow key={r.request_id} host={host} busy={busy} device={device} request={r} />;
        }
        return <div key={r.request_id} className="row stack grant-edit">
          <div className="grant-who"><strong><bdi>{r.name}</bdi> · {t(r.grant_id ? "隔离终端" : "访问申请")}</strong><Countdown end={r.expires_at_ms} /></div>
          <span className="mono grant-pin">{r.fingerprint}</span>
          {r.grant_id && <p>{t("独立容器，无外网、无本机文件。空闲 5 分钟或满 30 分钟断开。")}</p>}
          <div className="confirm-actions">
            <button className="btn" disabled={busy} onClick={() => void decide({ action: "decline", request_id: r.request_id })}>{t("拒绝")}</button>
            {device && r.grant_id && <button className="btn btn--primary" disabled={busy || Date.now() >= r.expires_at_ms}
              onClick={() => void decide({ action: "approve_terminal", request_id: r.request_id, grant_id: r.grant_id })}>{t("仅允许这一次")}</button>}
          </div>
        </div>;
      })}
    </Group>
  );
}

export function WorkspaceGrants({ host, busy }: Props) {
  const { trustedDevices, t } = useAppContext();
  return (
    <Group title={t("设备权限")} side={<span className="count">{host.grants.length} / {trustedDevices.length}</span>}>
      {!trustedDevices.length && <Row title={t("先配对一台电脑")} />}
      {trustedDevices.map(device => {
        const grant = grantFor(host, device.device_id, device.public_key_fingerprint);
        if (host.pending.some(r => !r.grant_id && r.device_id === device.device_id)) {
          return <Row key={device.device_id} title={device.alias || device.device_name} sub={t("等待确认")} />;
        }
        return <GrantRow key={[host.epoch, device.device_id, device.paired_at_ms, grant?.id].join(":")} host={host} busy={busy} device={device} />;
      })}
    </Group>
  );
}

function GrantRow({ host, busy, device, request }: Props & { device: TrustedDeviceDto; request?: PendingRequest }) {
  const { t, locale } = useAppContext();
  const decide = useAccessDecision();
  const name = device.alias || device.device_name;
  const grant = grantFor(host, device.device_id, device.public_key_fingerprint);
  const [edit, setEdit] = useState(!!request);
  const [level, setLevel] = useState<AccessLevel>(grant?.level ?? "read");
  const [lifetime, setLifetime] = useState<Lifetime>(grant?.lifetime ?? "session");
  const [folder, setFolder] = useState<"root" | "pick">(grant && grant.folder !== host.shared_root ? "pick" : "root");
  const [confirm, setConfirm] = useState(false);
  const deadline = grant?.expires_at_ms ? new Date(grant.expires_at_ms).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" }) : "";
  const sensitive = level === "read_write_delete" || lifetime === "standing";

  const apply = async () => {
    if (sensitive && !confirm) { setConfirm(true); return; }
    setConfirm(false);
    const result = await decide({
      action: "grant", epoch: host.epoch, device_id: device.device_id,
      fingerprint: device.public_key_fingerprint, paired_at_ms: device.paired_at_ms,
      previous: grant?.id ?? null, request_id: request?.request_id ?? null,
      level, lifetime, pick_subfolder: folder === "pick"
    });
    if (result && grantFor(result, device.device_id, device.public_key_fingerprint)?.id !== grant?.id) setEdit(false);
  };

  if (!edit) return (
    <Row title={<bdi>{name}</bdi>} className="grant-row" sub={grant ? <>
      {t(levelLabel[grant.level])} · {deadline ? t("到 {time}", { time: deadline }) : t(lifetimeLabel[grant.lifetime])}
      <span className="mono grant-path">{grant.folder}</span>
    </> : t("未授权")}>
      <div className="confirm-actions">
        {grant && <button type="button" className="btn btn--plain is-danger" disabled={busy}
          onClick={() => void decide({ action: "revoke", grant_id: grant.id })}>{t("撤销授权")}</button>}
        <button className="btn" disabled={busy} onClick={() => setEdit(true)}>{t(grant ? "更改" : "授权")}</button>
      </div>
    </Row>
  );

  return <div className="row stack grant-edit" onKeyDown={event => {
    if (event.key !== "Escape") return;
    if (confirm) { event.stopPropagation(); setConfirm(false); }
    else if (!request) { event.stopPropagation(); setEdit(false); }
  }}>
    <div className="grant-who">
      <strong><bdi>{name}</bdi>{request && <> · {t("申请{level}", { level: t(levelLabel[request.level]) })}</>}</strong>
      {request && <Countdown end={request.expires_at_ms} />}
    </div>
    <span className="mono grant-pin">{device.public_key_fingerprint}</span>
    {request?.reason && <blockquote><bdi>{request.reason}</bdi></blockquote>}
    <div className="grant-option">
      <span>{t("共享文件夹")}</span>
      <Seg label={t("共享文件夹")} items={[["root", host.shared_root_label || ""], ["pick", t("选择子文件夹…")]]}
        value={folder} onChange={setFolder} disabled={busy || confirm} />
    </div>
    <div className="grant-option">
      <span>{t("权限")}</span>
      <Seg label={t("权限")} items={LEVELS.map(l => [l, t(levelLabel[l])] as const)} value={level} onChange={setLevel}
        disabled={l => busy || confirm || (!!request && LEVELS.indexOf(l) > LEVELS.indexOf(request.level))} />
    </div>
    <div className="grant-option">
      <span>{t("有效期")}</span>
      <Seg label={t("有效期")} items={LIFETIMES.map(l => [l, t(lifetimeLabel[l])] as const)} value={lifetime} onChange={setLifetime} disabled={busy || confirm} />
    </div>
    {confirm && <p role="alert">{t("{name} · {level} · {term}", { name, level: t(levelLabel[level]), term: t(lifetimeLabel[lifetime]) })}</p>}
    <div className="confirm-actions">
      <button className="btn" disabled={busy} onClick={() => {
        if (confirm) setConfirm(false);
        else if (request) void decide({ action: "decline", request_id: request.request_id });
        else setEdit(false);
      }}>{t(request && !confirm ? "拒绝" : "取消")}</button>
      <button className={confirm ? "btn btn--danger-solid" : "btn btn--primary"}
        disabled={busy || (!!request && Date.now() >= request.expires_at_ms)} onClick={() => void apply()}>
        {t(confirm ? "确认授权" : folder === "pick" ? "选择并授权…" : "授权")}
      </button>
    </div>
  </div>;
}
