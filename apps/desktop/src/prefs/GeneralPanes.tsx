/* 设置 · 通用、收发文件：照原型 PANE_BODY.general / transfer，只放宿主真能改的设置。
   保存位置、来件规则写宿主配置；收件开着时改保存位置会静默重开收件让它马上生效（AppContext.reopenReceive），
   正在收东西时不让改。开机启动、同名文件处理这些宿主还没有的不放进来。 */
import { useAppContext } from "../context/AppContext";
import type { ReceivePolicyMode } from "../context/helpers";
import { LOCALE_OPTIONS, type Locale } from "../i18n";
import { toggleReceive } from "../shell/actions";
import { FolderTile } from "../ui/icons";
import { Group, Row, Select, Seg, Switch } from "../ui/lattice";
import { setMotionPref, setThemePref, themePrefOf, useLocalPrefs, type MotionPref, type ThemePref } from "./localPrefs";

export function GeneralPane() {
  const ctx = useAppContext();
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

export function TransferPane() {
  const ctx = useAppContext();
  const { t } = ctx;
  const organize = ctx.snapshot?.organize_receive_by_device ?? false;
  const policy: ReceivePolicyMode = ctx.receivePolicy;
  const busy = ctx.busy !== null;
  const receiving = ctx.receiveSession !== null;
  const policies: ReadonlyArray<readonly [ReceivePolicyMode, string]> = [
    ["always_ask", t("每次问我")],
    ["auto_accept_trusted", t("直接收下")],
    ["block_all", t("一律拒收")]
  ];

  return (
    <>
      <Group title={t("保存")} foot={ctx.receiveInFlight ? t("正在接收，收完再改保存位置。") : undefined}>
        <div className="row">
          <div className="row-lead">
            <FolderTile />
            <div className="row-main"><strong>{t("保存位置")}</strong><span className="mono">{ctx.receiveDir || "—"}</span></div>
          </div>
          <div className="confirm-actions">
            <button type="button" className="btn btn--plain" disabled={!ctx.receiveDir} onClick={() => void ctx.openPath(ctx.receiveDir)}>{t("打开")}</button>
            <button type="button" className="btn" disabled={busy || !ctx.snapshot || ctx.receiveInFlight} onClick={() => void ctx.chooseReceiveDir()}>{t("更改…")}</button>
          </div>
        </div>
        <Row title={t("按发送设备分子文件夹")} sub={t("每台设备的文件放进以它命名的文件夹")}>
          <Switch on={organize} label={t("按发送设备分子文件夹")} disabled={busy || !ctx.snapshot} onChange={(next) => void ctx.updateOrganizeByDevice(next)} />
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
        <Row title={t("收到文字时复制到剪贴板")}>
          <Switch on={ctx.autoCopyTextSnippets} label={t("收到文字时复制到剪贴板")} onChange={ctx.setTextSnippetAutoCopy} />
        </Row>
      </Group>
    </>
  );
}
