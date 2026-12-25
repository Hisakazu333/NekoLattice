/* 只在被控端选择文件夹、批准设备权限和逐次批准隔离终端。 */
import { useEffect, useState } from "react";
import { useAppContext } from "../context/AppContext";
import { errorMessage } from "../context/helpers";
import { useNav } from "../shell/nav";
import { availableFolder, refreshHostShare, runHostShare, useHostShare, type HostShareCommand, type HostShare } from "../shell/hostShare";
import { SendDialog } from "../ui/SendDialog";
import { FolderTile } from "../ui/icons";
import { Group, Row, Switch } from "../ui/lattice";
import { ConfirmRow, useCopy } from "./parts";
import { WorkspaceGrants, WorkspaceRequests } from "./WorkspaceGrants";
import { WorkspaceAudit } from "./WorkspaceAudit";
import { invokeCommand } from "../tauri";

/** Both entry points only enable requests. Selecting a folder and approving each device stay separate. */
export function ShareSwitch({ host, busy, onToggle }: { host: HostShare | null; busy: boolean; onToggle?: () => void }) {
  const { t, setError } = useAppContext();
  const nav = useNav();
  const [confirm, setConfirm] = useState(false);
  const close = () => setConfirm(false);
  const change = async (enabled: boolean) => {
    close();
    onToggle?.();
    try {
      const next = await runHostShare("set_remote_access_enabled", { enabled });
      if (!next) return;
      if (next.enabled && (!next.listening || next.error)) {
        nav.toast(t(next.error || "共享没有启动"), { tone: "error", icon: "alert" });
        return;
      }
      nav.toast(t(!next.enabled ? "已关闭共享" : availableFolder(next) ? "已打开共享" : "还没选文件夹"));
    } catch (cause) {
      setError(errorMessage(cause));
      void refreshHostShare();
    }
  };
  return <>
    <Switch on={!!host?.enabled} disabled={!host || busy} label={t("允许访问申请")}
      onChange={(next) => {
        if (!next && host && (host.grants.length || host.active_terminals)) setConfirm(true);
        else void change(next);
      }} />
    {confirm && host?.enabled && (
      <SendDialog title={t("关闭共享？")} close={close}>
        <p>{t("原有授权会立即失效。")}</p>
        <div className="confirm-actions">
          <button type="button" className="btn" data-initial="" onClick={close}>{t("取消")}</button>
          <button type="button" className="btn btn--danger-solid" disabled={busy} onClick={() => void change(false)}>{t("关闭共享")}</button>
        </div>
      </SendDialog>
    )}
  </>;
}

export function WorkspacePane() {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const { host, shared, busy: working, failed, unavailable } = useHostShare();
  const [confirmRoot, setConfirmRoot] = useState<string | null>(null);
  const on = host?.enabled ?? false;
  const confirmTerminal = !!shared && !!confirmRoot && confirmRoot === host?.shared_root;

  useEffect(() => {
    if (!shared || confirmRoot !== host?.shared_root || host?.terminal_enabled) setConfirmRoot(null);
  }, [shared, confirmRoot, host?.shared_root, host?.terminal_enabled]);

  const [engine, setEngine] = useState<{ available: boolean; image: string } | null>(null);
  const [probe, refresh] = useState(0);
  const copy = useCopy();
  useEffect(() => {
    if (!confirmTerminal) { setEngine(null); return; }
    let current = true;
    setEngine(null);
    invokeCommand<{ available: boolean; image: string }>("remote_access_isolation")
      .then(result => { if (current) setEngine(result); })
      .catch(() => { if (current) setEngine({ available: false, image: "" }); });
    return () => { current = false; };
  }, [confirmTerminal, probe]);

  const run = async (command: HostShareCommand, args: Record<string, unknown> | undefined, done: string | null) => {
    setConfirmRoot(null);
    const previous = host;
    try {
      const next = await runHostShare(command, args);
      if (!next) return;
      if (next.enabled && (!next.listening || next.error)) {
        nav.toast(t(next.error || "共享没有启动"), { tone: "error", icon: "alert" });
        return;
      }
      // 在系统文件夹选择器里取消时宿主原样返回，不提示「已更新」
      const message = command === "select_remote_access_shared_root"
        ? (next.shared_root !== previous?.shared_root ? "共享文件夹已更新" : null)
        : done;
      if (message) nav.toast(t(message));
    } catch (error) {
      ctx.setError(errorMessage(error));
      void refreshHostShare();
    }
  };

  const toggleTerminal = (next: boolean) => {
    if (next) { if (shared && host?.shared_root) setConfirmRoot(host.shared_root); return; }
    void run("set_remote_access_terminal_enabled", { enabled: false }, "已关闭远程终端");
  };

  if (failed) return <Group title={t("共享文件夹")}>
    <Row title={t("无法读取共享状态")}>
      <button type="button" className="btn" onClick={() => void refreshHostShare()}>{t("重试")}</button>
    </Row>
  </Group>;

  return (
    <>
      {host && <WorkspaceRequests host={host} busy={working} />}
      <Group title={t("共享文件夹")} foot={t("配对不授予访问权。撤销、解除配对、关闭共享或更换文件夹后，原授权立即失效。")}>
        <Row title={t("允许访问申请")} sub={shared ? t("已授权 {n} 台设备", { n: host?.grants.length ?? 0 }) : undefined}>
          <ShareSwitch host={host} busy={working} onToggle={() => setConfirmRoot(null)} />
        </Row>
        {on && (host?.shared_root
          ? (
            <div className="row">
              <div className="row-lead">
                <FolderTile />
                <div className="row-main">
              <strong>{host.shared_root_label || host.shared_root}</strong>
              {host.shared_root_label && host.shared_root_label !== host.shared_root &&
                <span className="mono">{host.shared_root}</span>}
            </div>
              </div>
              <div className="confirm-actions">
                <button type="button" className="btn" disabled={working} onClick={() => void run("select_remote_access_shared_root", { title: t("选择要共享给可信设备的文件夹") }, null)}>{t("更换…")}</button>
                <button type="button" className="btn btn--plain is-danger" disabled={working} onClick={() => void run("clear_remote_access_shared_root", { expectedRoot: host.shared_root }, "已移除共享文件夹")}>{t("移除")}</button>
              </div>
            </div>
          )
          : (
            <Row title={t("还没选文件夹")} sub={t("未选择：远程设备无法访问任何文件")}>
              <button type="button" className="btn" disabled={working} onClick={() => void run("select_remote_access_shared_root", { title: t("选择要共享给可信设备的文件夹") }, null)}>{t("选择文件夹…")}</button>
            </Row>
          ))}
        {unavailable && <Row title={t("共享没有启动")} sub={host?.error ? t(host.error) : undefined} />}
      </Group>
      {host && shared && <WorkspaceGrants host={host} busy={working} />}
      <Group title={t("隔离终端")}>
        <Row title={t("允许终端申请")} sub={shared ? t("每次都需要你确认。仅在独立容器中运行。") : t("先打开共享文件夹")}>
          <Switch on={host?.terminal_enabled ?? false} label={t("允许终端申请")} disabled={!on || (!shared && !host?.terminal_enabled) || working || confirmTerminal} onChange={toggleTerminal} />
        </Row>
        {confirmTerminal && !engine && <Row title={t("正在检查隔离环境…")} />}
        {confirmTerminal && engine && !engine.available && <div className="row stack">
          <div className="row-main"><strong>{t("隔离终端不可用，请检查本机 Docker 和指定镜像")}</strong>
            {engine.image && <span className="mono grant-pin">{engine.image}</span>}
          </div>
          <div className="confirm-actions">
            <button className="btn" onClick={() => setConfirmRoot(null)}>{t("取消")}</button>
            {engine.image && <button className="btn" onClick={() => copy("docker pull " + engine.image, "已复制")}>{t("复制安装命令")}</button>}
            <button className="btn" onClick={() => refresh(p => p + 1)}>{t("重试")}</button>
          </div>
        </div>}
        {confirmTerminal && engine?.available && (
          <ConfirmRow
            title={t("允许已授权设备申请终端？")}
            sub={t("独立容器，无外网、无本机文件。空闲 5 分钟或满 30 分钟断开。")}
            yes={t("允许申请")}
            busy={working}
            onNo={() => setConfirmRoot(null)}
            onYes={() => void run("set_remote_access_terminal_enabled", { enabled: true, expectedRoot: confirmRoot }, "已允许终端申请")}
          />
        )}
        {host?.active_terminals ? <Row title={t("{n} 个远程终端开着", { n: host.active_terminals })} sub={t("关掉远程终端会立刻断开它们")} /> : null}
      </Group>
      {host && <WorkspaceAudit count={host.audit_count} busy={working} />}
    </>
  );
}
