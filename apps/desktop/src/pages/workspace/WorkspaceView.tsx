/* 打开着的远程工作区：照原型 wsPage()。上面是对方设备和「终端 / 断开」，接着是位置栏、文件列表 + 预览栏，
   终端打开时贴在最下面。全部走 remote_access_* 真实命令，没有示例文件和假输出。
   远程工作区只走局域网 TCP（对方的 REMOTE_ACCESS_PORT），所以没有原型里的 n0 中继提示。
   对方掉线时这一页不卸载：编辑器只读、改动类按钮停用，顶上说明修改还在；有没保存的修改时，离开这一页、关窗口先问。 */
import { useCallback, useEffect, useState, type MouseEvent } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { isTauriRuntime } from "../../tauri";
import { useAppContext } from "../../context/AppContext";
import { useNav } from "../../shell/nav";
import type { DeviceView } from "../../shell/model";
import { Art, Ic } from "../../ui/icons";
import { cx } from "../../ui/lattice";
import type { RemoteEntry } from "./types";
import { copyTextToClipboard } from "../../context/helpers";
import { useWorkspace } from "./useWorkspace";
import { useTerminal } from "./useTerminal";
import { WsTools } from "./WsTools";
import { WsFiles } from "./WsFiles";
import { WsPreview } from "./WsPreview";
import { WsTerminal } from "./WsTerminal";
import { WsContextMenu, type CtxItem, type CtxMenu } from "./WsContextMenu";
import { WsUnavailable } from "./WsUnavailable";

export function WorkspaceView({ device, rootLabel: rootHint }: { device: DeviceView; rootLabel: string }) {
  const { t } = useAppContext();
  const { go, toast, setLeaveGuard, closePrefs, setPaletteOpen } = useNav();
  const ws = useWorkspace({ deviceId: device.id, deviceName: device.name, fingerprint: device.fingerprint, online: device.online, t, toast });
  const { guard, guardClose } = ws;
  // 侧栏、命令面板、后退换页面时，有没保存的修改就先在预览栏问一下
  useEffect(() => {
    setLeaveGuard(guard);
    return () => setLeaveGuard(null);
  }, [guard, setLeaveGuard]);
  // A close request can arrive while a settings sheet or search covers the editor.
  useEffect(() => {
    if (ws.confirm?.kind !== "discard") return;
    closePrefs();
    setPaletteOpen(false);
  }, [ws.confirm, closePrefs, setPaletteOpen]);
  // 关窗口也一样：拦下关闭，选「放弃修改」后才真的关
  useEffect(() => {
    if (!isTauriRuntime()) return;
    const win = getCurrentWindow();
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void win.onCloseRequested((event) => {
      if (!guardClose()) return;
      event.preventDefault();
      guard(() => { void win.destroy(); });
    }).then((stop) => { if (disposed) stop(); else unlisten = stop; }).catch(() => undefined);
    return () => { disposed = true; unlisten?.(); };
  }, [guard, guardClose]);
  const root = ws.rootLabel || rootHint || t("共享文件夹");
  const term = useTerminal(device.id, ws.grantId, ws.terminalAllowed);
  const termOpen = term.phase !== "idle";
  const termOff = !ws.terminalAllowed;
  const [menu, setMenu] = useState<CtxMenu | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);

  const backToDevice = () => go(device.trusted ? `dev:${device.id}` : "remote");

  useEffect(() => {
    if (!ws.online) closeMenu();
  }, [ws.online, closeMenu]);
  if (ws.revoked && !ws.dirty) {
    return <WsUnavailable icon="folderOpen" title={t("文件夹授权已失效，请重新申请")}
      sub={device.name} t={t} backLabel={t("远程工作区")} onBack={() => go("remote")} />;
  }
  if (ws.fatal) {
    return (
      <WsUnavailable
        icon="folderOpen"
        title={t("打不开 {name} 的共享文件夹", { name: device.name })}
        sub={t(ws.fatal)}
        t={t}
        onRetry={device.online ? ws.retry : undefined}
        backLabel={device.trusted ? undefined : t("远程工作区")}
        onBack={backToDevice}
      />
    );
  }

  const toggleTerm = () => {
    if (termOpen) term.close();
    else void term.start();
  };

  const leave = () => ws.guard(() => {
    term.close();
    toast(t("已断开 {name} 的「{root}」", { name: device.name, root }));
    backToDevice();
  });

  const copyDraft = () => {
    copyTextToClipboard(ws.draft)
      .then(() => toast(t("已复制草稿"), { icon: "copy" }))
      .catch(() => toast(t("复制失败"), { tone: "error", icon: "alert" }));
  };

  const copyPath = (entry: RemoteEntry) => {
    // 对方不把绝对路径发过来，这里复制的是共享文件夹里的相对路径
    copyTextToClipboard(entry.path)
      .then(() => toast(t("已复制 {path}", { path: entry.path })))
      .catch(() => toast(t("复制失败"), { tone: "error", icon: "alert" }));
  };

  const openMenu = (event: MouseEvent, entry: RemoteEntry) => {
    event.preventDefault();
    if (ws.busy || ws.confirm || !ws.online) return;
    setMenu({
      x: event.clientX,
      y: event.clientY,
      title: entry.name,
      items: [
        entry.is_directory
          ? { icon: "folderOpen", label: t("打开"), run: () => ws.navigate(entry.path) }
          : { icon: "down", label: t("下载到这台电脑"), run: () => void ws.copy(entry), disabled: !ws.downloadAllowed(entry) },
        { icon: "copy", label: t("复制路径"), run: () => copyPath(entry) },
        ...(ws.writable ? [{ icon: "pen", label: t("重命名…"), run: () => ws.beginRename(entry) } satisfies CtxItem] : []),
        ...(ws.deletable ? ["-" as const,
          { icon: "trash", label: t("从 {name} 上删除…", { name: device.name }), run: () => ws.askDelete(entry), danger: true } satisfies CtxItem] : [])
      ]
    });
  };

  return (
    <div className="ws">
      <div className="ws-bar">
        <Art id={device.art} />
        <div className="ws-who"><strong>{device.name}</strong><span>{device.online ? t("局域网") : t("离线")}</span></div>
        <span className="cap"><Ic name="lock" size="sm" />{t(ws.level)}</span>
        <div className="ws-bar-actions">
          {termOff
            ? <span className="tag" title={t("对方没有开放远程终端")}>{t("终端未开放")}</span>
            : (
              <button type="button" className={cx("btn", termOpen && "is-on")} aria-pressed={termOpen} disabled={!ws.grantId && !termOpen} onClick={toggleTerm}>
                <Ic name="terminal" />{t(termOpen ? "断开终端" : "申请终端")}
              </button>
            )}
          <button type="button" className="btn" disabled={ws.busy} onClick={leave}>{t("断开")}</button>
        </div>
      </div>
      {ws.revoked && (
        <p className="ws-relay" role="status">
          <span>{t("文件夹授权已失效，请重新申请")}</span>
          {ws.dirty && <button className="btn" type="button" onClick={copyDraft}><Ic name="copy" />{t("复制草稿")}</button>}
          <button className="btn" type="button" onClick={() => go("remote")}>{t("远程工作区")}</button>
        </p>
      )}
      {ws.unavailable && (
        <p className="ws-relay" role="status">
          <span>{t("暂时连不上共享文件夹，正在重试…")}</span>
          {ws.dirty && <button className="btn" type="button" onClick={copyDraft}><Ic name="copy" />{t("复制草稿")}</button>}
        </p>
      )}
      {!device.online && !ws.revoked && (
        <p className="ws-relay" role="status">
          <span>{!device.trusted ? t("无法确认原配对，工作区已转为只读") : ws.dirty
            ? t("{name} 离线了。没保存的修改还在，它重新上线后可以接着保存。", { name: device.name })
            : t("{name} 离线了，重新上线后会自动刷新。", { name: device.name })}</span>
          {ws.dirty && <button className="btn" type="button" onClick={copyDraft}><Ic name="copy" />{t("复制草稿")}</button>}
        </p>
      )}
      {!ws.revoked && <WsTools ws={ws} rootLabel={root} t={t} />}
      <div className={cx("ws-body", ws.revoked && "is-local-draft")}>
        {!ws.revoked && <WsFiles ws={ws} t={t} onContext={openMenu} />}
        <WsPreview ws={ws} deviceName={device.name} rootLabel={root} t={t} />
      </div>
      {termOpen && !ws.revoked && (
        <WsTerminal term={term} deviceName={device.name} t={t} />
      )}
      {menu && ws.online && <WsContextMenu menu={menu} onClose={closeMenu} />}
    </div>
  );
}
