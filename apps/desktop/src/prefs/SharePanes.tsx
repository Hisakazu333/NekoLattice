/* 设置 · 远程工作区、AI 与应用：照原型 PANE_BODY.workspace / bridge。
   共享开关、共享文件夹、远程终端走宿主 remote_access 命令（shell/hostShare.ts，和「这台电脑」磁贴读同一份）。
   宿主现在只有一个共享文件夹、对所有可信设备一视同仁，按设备授权和访问申请标「规划中」。
   本机接入（local bridge）随应用一直运行，没有开关；规则那几条是宿主强制的。 */
import { useState } from "react";
import { useAppContext } from "../context/AppContext";
import { errorMessage } from "../context/helpers";
import { useNav } from "../shell/nav";
import { runHostShare, useHostShare, type HostShareCommand } from "../shell/hostShare";
import { FolderTile, Ic, Pix } from "../ui/icons";
import { AlwaysTag, Group, PlannedTag, Row, Switch } from "../ui/lattice";
import { ConfirmRow, OkRow } from "./parts";

export function WorkspacePane() {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const host = useHostShare();
  const [confirmTerminal, setConfirmTerminal] = useState(false);
  const [working, setWorking] = useState(false);
  const on = host?.enabled ?? false;

  const run = async (command: HostShareCommand, args: Record<string, unknown> | undefined, done: string | null) => {
    setWorking(true);
    const previous = host;
    try {
      const next = await runHostShare(command, args);
      // 在系统文件夹选择器里取消时宿主原样返回，不提示「已更新」
      const message = command === "select_remote_access_shared_root"
        ? (next.shared_root !== previous?.shared_root ? "共享文件夹已更新" : null)
        : done;
      if (message) nav.toast(t(message));
    } catch (error) {
      ctx.setError(errorMessage(error));
    } finally {
      setWorking(false);
    }
  };

  const toggleTerminal = (next: boolean) => {
    if (next) { setConfirmTerminal(true); return; }
    void run("set_remote_access_terminal_enabled", { enabled: false }, "已关闭远程终端");
  };

  return (
    <>
      <Group title={t("共享文件夹")} foot={t("配对本身不会授予远程访问；打开后，所有可信设备都能浏览这个文件夹。")}>
        <Row title={t("允许别的设备打开共享文件夹")}>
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
                <button type="button" className="btn" disabled={working} onClick={() => void run("select_remote_access_shared_root", undefined, null)}>{t("更换…")}</button>
                <button type="button" className="btn btn--plain is-danger" disabled={working} onClick={() => void run("clear_remote_access_shared_root", undefined, "已移除共享文件夹")}>{t("移除")}</button>
              </div>
            </div>
          )
          : (
            <Row title={t("还没选文件夹")} sub={t("未选择：远程设备无法访问任何文件")}>
              <button type="button" className="btn" disabled={working} onClick={() => void run("select_remote_access_shared_root", undefined, null)}>{t("选择文件夹…")}</button>
            </Row>
          ))}
        {on && host?.error && <Row title={t("共享没有启动")} sub={host.error} />}
        {on && !host?.error && host?.listening && <OkRow title={t("正在等待连接")} sub={`${t("端口")} ${host.port}`} />}
        {on && <Row title={t("按设备分别授权")}><PlannedTag /></Row>}
      </Group>
      <Group title={t("远程终端")}>
        <Row title={t("远程终端")} sub={on ? t("以你的身份执行命令，不受文件夹限制") : t("先打开共享文件夹")}>
          <Switch on={host?.terminal_enabled ?? false} label={t("远程终端")} disabled={!on || working || confirmTerminal} onChange={toggleTerminal} />
        </Row>
        {confirmTerminal && (
          <ConfirmRow
            title={t("确定开放远程终端？")}
            sub={t("可信设备能以你的身份执行任意命令，不受共享文件夹限制")}
            yes={t("开放终端")}
            busy={working}
            onNo={() => setConfirmTerminal(false)}
            onYes={() => { setConfirmTerminal(false); void run("set_remote_access_terminal_enabled", { enabled: true }, "已开放远程终端"); }}
          />
        )}
        <Row title={t("每次打开都先问我")}><PlannedTag /></Row>
      </Group>
      <Group title={t("正在访问")}>
        <Row title={host?.active_terminals ? t("{n} 个远程终端开着", { n: host.active_terminals }) : t("没有打开的远程终端")} />
        <Row title={t("谁在浏览共享文件夹")}><PlannedTag /></Row>
      </Group>
      <Group title={t("以后")}>
        <Row title={t("访问申请")}><PlannedTag /></Row>
        <Row title={t("访问记录")}><PlannedTag /></Row>
      </Group>
    </>
  );
}

export function BridgePane() {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const status = ctx.localBridgeStatus;
  const now = Date.now();
  const granted = new Set(ctx.localBridgeAuthorizations.filter((auth) => !auth.expires_at_ms || auth.expires_at_ms > now).map((auth) => auth.client_id)).size;
  const pending = ctx.localBridgePendingActions.length + (status?.pending_authorization_client ? 1 : 0);
  const address = status ? `${status.bind_host}:${status.port}` : "";

  return (
    <>
      <Group title={t("AI 与应用")}>
        <Row title={t("允许 AI 工具和应用接入")} sub={address ? <span className="mono">{address}</span> : t("只接受这台电脑上的程序")}>
          <AlwaysTag />
        </Row>
        <button type="button" className="link-row" onClick={() => nav.go("access")}>
          <span className="icon-tile ctile c-violet"><Pix name="shield" /></span>
          <span className="row-main"><strong>{t("管理授权")}</strong><span>{granted ? t("{n} 个应用已授权", { n: granted }) : t("还没有应用接入")}</span></span>
          {pending ? <span className="badge">{pending}</span> : <span />}
          <Ic name="chev" size="sm" className="chev" />
        </button>
      </Group>
      <Group title={t("规则")}>
        <Row title={t("先核对授权码")}><AlwaysTag /></Row>
        <Row title={t("按权限授权，到期失效")}><AlwaysTag /></Row>
        <Row title={t("发送和导入要你逐次同意")}><AlwaysTag /></Row>
        <Row title={t("不能执行命令，也不能用远程终端")}><AlwaysTag /></Row>
      </Group>
      <Group title={t("以后")}>
        <Row title={t("MCP 服务")}><PlannedTag /></Row>
        <Row title={t("按设备限制授权")}><PlannedTag /></Row>
      </Group>
    </>
  );
}
