/* 设置 · 远程工作区：照原型 PANE_BODY.workspace。
   共享开关、共享文件夹、远程终端走宿主 remote_access 命令（shell/hostShare.ts，和「这台电脑」磁贴读同一份）。
   宿主现在只有一个共享文件夹、对所有可信设备一视同仁，脚注照实写清楚别的设备能做什么；
   按设备授权、访问申请这些还没有的不放进来（见 #297）。AI 与应用在侧栏「接入」页管理。 */
import { useEffect, useState } from "react";
import { useAppContext } from "../context/AppContext";
import { errorMessage } from "../context/helpers";
import { useNav } from "../shell/nav";
import { availableFolder, refreshHostShare, runHostShare, useHostShare, type HostShareCommand } from "../shell/hostShare";
import { FolderTile } from "../ui/icons";
import { Group, Row, Switch } from "../ui/lattice";
import { ConfirmRow } from "./parts";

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

  useEffect(() => {
    if (!host?.terminal_enabled) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) void refreshHostShare();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [host?.terminal_enabled]);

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
      if (message) {
        const needsFolder = command === "set_remote_access_enabled" && next.enabled && !availableFolder(next);
        nav.toast(t(needsFolder ? "还没选文件夹" : message));
      }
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
      <Group title={t("共享文件夹")} foot={t("配对本身不会授予远程访问。打开后，所有在线的可信设备都能查看、修改和删除这个文件夹里的文件。")}>
        <Row title={t("允许别的设备打开共享文件夹")} sub={shared ? t("可信设备现在能打开") : undefined}>
          <Switch on={on} label={t("允许别的设备打开共享文件夹")} disabled={!host || working} onChange={(next) => void run("set_remote_access_enabled", { enabled: next }, next ? "已打开共享" : "已关闭共享")} />
        </Row>
        {on && (host?.shared_root
          ? (
            <div className="row">
              <div className="row-lead">
                <FolderTile />
                <div className="row-main"><strong>{host.shared_root_label || host.shared_root}</strong><span className="mono">{host.shared_root}</span></div>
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
      <Group title={t("远程终端")}>
        <Row title={t("远程终端")} sub={shared ? t("以你的身份执行命令，不受文件夹限制") : t("先打开共享文件夹")}>
          <Switch on={host?.terminal_enabled ?? false} label={t("远程终端")} disabled={!on || (!shared && !host?.terminal_enabled) || working || confirmTerminal} onChange={toggleTerminal} />
        </Row>
        {confirmTerminal && (
          <ConfirmRow
            title={t("确定开放远程终端？")}
            sub={t("可信设备能以你的身份执行任意命令，不受共享文件夹限制")}
            yes={t("开放终端")}
            busy={working}
            onNo={() => setConfirmRoot(null)}
            onYes={() => void run("set_remote_access_terminal_enabled", { enabled: true, expectedRoot: confirmRoot }, "已开放远程终端")}
          />
        )}
        {host?.active_terminals ? <Row title={t("{n} 个远程终端开着", { n: host.active_terminals })} sub={t("关掉远程终端会立刻断开它们")} /> : null}
      </Group>
    </>
  );
}
