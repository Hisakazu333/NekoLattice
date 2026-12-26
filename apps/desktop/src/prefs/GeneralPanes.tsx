/* 设置 · 通用、收发文件：只放真能改、改了马上生效的设置。
   登录时打开走宿主 get/set_launch_at_login（各系统自己的自启动登记）。
   保存位置二选一：NekoLattice 自己的文件夹（~/NekoLattice，没有就建）或自己选的文件夹；
   收件开着时改保存位置会静默重开收件让它马上生效（AppContext.reopenReceive），正在收东西时不让改。 */
import { useEffect, useState } from "react";
import { useAppContext } from "../context/AppContext";
import { errorMessage } from "../context/helpers";
import { invokeCommand, isTauriRuntime } from "../tauri";
import { tildePath } from "../pages/device/deviceData";
import type { ReceivePolicyMode } from "../context/helpers";
import { LOCALE_OPTIONS, type Locale } from "../i18n";
import { keyLabel } from "../shell/Sidebar";
import { shortcuts } from "../shell/shortcuts";
import { toggleReceive } from "../shell/actions";
import { useNav } from "../shell/nav";
import { FolderTile } from "../ui/icons";
import { Group, Row, Select, Seg, Switch, cx } from "../ui/lattice";
import { setMotionPref, setOpenAfterReceive, setThemePref, themePrefOf, useLocalPrefs, type MotionPref, type ThemePref } from "./localPrefs";

/** 登录时打开：先读系统里现在登记没登记，改完再读一次，显示的永远是系统里的真实状态 */
function LaunchRow() {
  const ctx = useAppContext();
  const { t } = ctx;
  const [on, setOn] = useState<boolean | null>(null);
  const [working, setWorking] = useState(false);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    invokeCommand<boolean>("get_launch_at_login").then(setOn).catch(() => setOn(null));
  }, []);

  const change = async (next: boolean) => {
    setWorking(true);
    try {
      setOn(await invokeCommand<boolean>("set_launch_at_login", { enabled: next }));
    } catch (error) {
      ctx.setError(errorMessage(error));
    } finally {
      setWorking(false);
    }
  };

  return (
    <Row title={t("登录时打开 NekoLattice")} sub={t("开机登录后自动打开，收件开关保持上次的状态")}>
      <Switch on={on ?? false} label={t("登录时打开 NekoLattice")} disabled={on === null || working} onChange={(next) => void change(next)} />
    </Row>
  );
}

export function GeneralPane() {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const local = useLocalPrefs();
  const themes: ReadonlyArray<readonly [ThemePref, string]> = [["system", t("跟随系统")], ["light", t("浅色")], ["dark", t("深色")]];
  const motions: ReadonlyArray<readonly [MotionPref, string]> = [["system", t("跟随系统")], ["reduce", t("减少")]];
  const locales = LOCALE_OPTIONS.map((option) => [option.id, option.label] as const);
  const savedName = ctx.snapshot?.device_name ?? "";

  return (
    <>
      <Group title={t("外观与语言")}>
        <Row title={t("外观")}>
          <Seg label={t("外观")} items={themes} value={themePrefOf(local.followSystem, ctx.appearance)} onChange={(next) => setThemePref(next, ctx.setAppearance)} />
        </Row>
        <Row title={t("动态效果")}>
          <Seg label={t("动态效果")} items={motions} value={local.motion} onChange={setMotionPref} />
        </Row>
        <Row title={t("语言")}>
          <Select<Locale> label={t("语言")} value={ctx.locale} options={locales} onChange={ctx.setLocale} />
        </Row>
      </Group>
      <details className="shortcut-list">
        <summary>{t("快捷键")}</summary>
        <div className="list">
          {Object.entries(shortcuts).map(([key, label]) =>
            <div key={key}><span>{t(label)}</span><kbd>{keyLabel(key.toUpperCase())}</kbd></div>
          )}
          <div><span>{t("输入或粘贴文字")}</span><kbd>{keyLabel("V")}</kbd></div>
          <div><span>{t("发送")}</span><kbd>{keyLabel("Enter")}</kbd></div>
          <div><span>{t("收起草稿")}</span><kbd>Esc</kbd></div>
        </div>
      </details>
      <Group title={t("启动")}>
        <LaunchRow />
        <Row title={t("开始使用")}>
          <button type="button" className="btn" onClick={() => nav.go("tour")}>{t("再看一遍")}</button>
        </Row>
      </Group>
      <Group title={t("这台电脑")}>
        <Row title={t("名称")} sub={t("配对和发文件时别的设备看到的名字")}>
          <label>
            <span className="sr">{t("名称")}</span>
            <input
              className="input input--text"
              value={ctx.deviceNameInput}
              maxLength={32}
              disabled={ctx.busy === "device-name" || !ctx.snapshot}
              onChange={(event) => ctx.setDeviceNameInput(event.target.value)}
              onBlur={() => { if (ctx.deviceNameInput.trim()) void ctx.saveDeviceName(); else ctx.setDeviceNameInput(savedName); }}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.currentTarget.blur();
                // Esc 先撤回这次输入，不连带关掉设置
                if (event.key === "Escape" && ctx.deviceNameInput !== savedName) {
                  event.stopPropagation();
                  ctx.setDeviceNameInput(savedName);
                }
              }}
            />
          </label>
        </Row>
      </Group>
    </>
  );
}

export function OrganizeRow() {
  const ctx = useAppContext();
  const { t } = ctx;
  const busy = ctx.busy !== null;
  const organize = ctx.snapshot?.organize_receive_by_device ?? false;
  return (
    <Row title={t("按发送设备分文件夹")} sub={t("每台设备发来的放进以它命名的文件夹")}>
      <Switch on={organize} label={t("按发送设备分文件夹")} disabled={busy || !ctx.snapshot} onChange={(next) => void ctx.updateOrganizeByDevice(next)} />
    </Row>
  );
}

export function AutoCopyRow() {
  const ctx = useAppContext();
  const { t } = ctx;
  return (
    <Row title={t("收到文字时复制到剪贴板")}>
      <Switch on={ctx.autoCopyTextSnippets} label={t("收到文字时复制到剪贴板")} onChange={ctx.setTextSnippetAutoCopy} />
    </Row>
  );
}

export function TransferPane() {
  const ctx = useAppContext();
  const { t } = ctx;
  const policy: ReceivePolicyMode = ctx.receivePolicy;
  const busy = ctx.busy !== null;
  const receiving = ctx.receiveSession !== null;
  const local = useLocalPrefs();
  const dir = ctx.receiveDir || ctx.snapshot?.receive_dir || "";
  const isDefault = ctx.snapshot?.receive_dir_is_default ?? true;
  const folderLocked = busy || !ctx.snapshot || ctx.receiveInFlight;
  const policies: ReadonlyArray<readonly [ReceivePolicyMode, string]> = [
    ["always_ask", t("每次问我")],
    ["auto_accept_trusted", t("直接收下")],
    ["block_all", t("一律拒收")]
  ];

  return (
    <>
      <Group title={t("保存")} foot={ctx.receiveInFlight ? t("正在接收，收完再改保存位置。") : undefined}>
        <Row title={t("收到的文件存到")}>
          <Seg
            label={t("收到的文件存到")}
            items={[["default", t("NekoLattice 文件夹")], ["custom", t("自己选的文件夹…")]] as const}
            value={isDefault ? "default" : "custom"}
            disabled={folderLocked}
            onChange={(next) => void (next === "default" ? ctx.resetReceiveDir() : ctx.chooseReceiveDir())}
          />
        </Row>
        <div className={cx("row", "reveal")} key={isDefault ? "default" : "custom"}>
          <div className="row-lead">
            <FolderTile />
            <div className="row-main">
              <strong>{isDefault ? t("NekoLattice 文件夹") : t("自己选的文件夹")}</strong>
              <span className="mono">{tildePath(dir) || "—"}</span>
            </div>
          </div>
          <div className="confirm-actions">
            <button type="button" className="btn btn--plain" disabled={!dir} onClick={() => void ctx.openPath(dir)}>{t("打开")}</button>
            {!isDefault && <button type="button" className="btn" disabled={folderLocked} onClick={() => void ctx.chooseReceiveDir()}>{t("换一个…")}</button>}
          </div>
        </div>
        <OrganizeRow />
        <Row title={t("收完后打开所在文件夹")}>
          <Switch on={local.openAfterReceive} label={t("收完后打开所在文件夹")} onChange={setOpenAfterReceive} />
        </Row>
      </Group>
      <Group
        title={t("来件")}
        foot={policy === "block_all" ? t("谁发来的都会直接拒收。") : t("没配对的设备发来的总是先问你。")}
      >
        {!receiving && (
          <Row title={t("收件已关")} sub={t("别的设备现在发不过来")}>
            <button type="button" className="btn" disabled={busy} onClick={() => void toggleReceive(ctx)}>{t("打开收件")}</button>
          </Row>
        )}
        <Row title={t("可信设备发来的东西")}>
          <Seg label={t("可信设备发来的东西")} items={policies} value={policy} disabled={busy || !ctx.snapshot} onChange={(next) => void ctx.updateReceivePolicy(next)} />
        </Row>
        <AutoCopyRow />
      </Group>
    </>
  );
}
