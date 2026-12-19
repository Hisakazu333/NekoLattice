/* 设置 · 通用、收发文件：照原型 PANE_BODY.general / transfer。
   能改的都接宿主真实设置；宿主还没有的开关（开机启动、同名文件处理、收完之后、大文件先问）标「规划中」。 */
import { useAppContext } from "../context/AppContext";
import type { ReceivePolicyMode } from "../context/helpers";
import { LOCALE_OPTIONS, type Locale } from "../i18n";
import { FolderTile } from "../ui/icons";
import { AlwaysTag, Group, PlannedTag, Row, Select, Seg, Switch } from "../ui/lattice";
import { setMotionPref, setThemePref, themePrefOf, useLocalPrefs, type MotionPref, type ThemePref } from "./localPrefs";
import { trayName } from "./parts";

export function GeneralPane() {
  const ctx = useAppContext();
  const { t } = ctx;
  const local = useLocalPrefs();
  const tray = t(trayName(ctx.snapshot?.device_identity.platform));
  const themes: ReadonlyArray<readonly [ThemePref, string]> = [["system", t("跟随系统")], ["light", t("浅色")], ["dark", t("深色")]];
  const motions: ReadonlyArray<readonly [MotionPref, string]> = [["system", t("跟随系统")], ["reduce", t("减少")]];
  const locales = LOCALE_OPTIONS.map((option) => [option.id, option.label] as const);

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
        <Row title={t("名称")} sub={t("配对和收件时对方看到的名字")}>
          <label>
            <span className="sr">{t("名称")}</span>
            <input
              className="input input--text"
              value={ctx.deviceNameInput}
              maxLength={32}
              disabled={ctx.busy === "device-name"}
              onChange={(event) => ctx.setDeviceNameInput(event.target.value)}
              onBlur={() => void ctx.saveDeviceName()}
              onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
            />
          </label>
        </Row>
      </Group>
      <Group title={t("启动与后台")}>
        <Row title={t("开机时启动 NekoLattice")}><PlannedTag /></Row>
        <Row title={t("关闭窗口后继续收件")}><PlannedTag /></Row>
        <Row title={t("在{place}显示图标", { place: tray })}><PlannedTag /></Row>
      </Group>
    </>
  );
}

/** 导入区就是资料包暂存目录；没有资料包时宿主还没建它，就不给打开 */
function stagingDir(path: string | undefined): string | null {
  if (!path) return null;
  return path.replace(/[\\/]+$/, "").replace(/[\\/][^\\/]+$/, "") || null;
}

export function TransferPane() {
  const ctx = useAppContext();
  const { t } = ctx;
  const organize = ctx.snapshot?.organize_receive_by_device ?? false;
  const policy: ReceivePolicyMode = ctx.receivePolicy;
  const askNew: "ask" | "auto" = policy === "auto_accept_trusted" ? "auto" : "ask";
  const staged = ctx.stagedBundles.filter((bundle) => bundle.staging_status === "saved");
  const stageDir = stagingDir(ctx.stagedBundles[0]?.staging_path);
  const busy = ctx.busy !== null;

  return (
    <>
      <Group title={t("保存")}>
        <div className="row">
          <div className="row-lead">
            <FolderTile />
            <div className="row-main"><strong>{t("保存位置")}</strong><span className="mono">{ctx.receiveDir || "—"}</span></div>
          </div>
          <button type="button" className="btn" disabled={busy || !ctx.snapshot} onClick={() => void ctx.chooseReceiveDir()}>{t("更改…")}</button>
        </div>
        <Row title={t("按发送设备分子文件夹")} sub={t("每台设备的文件放进以它命名的文件夹")}>
          <Switch on={organize} label={t("按发送设备分子文件夹")} disabled={busy || !ctx.snapshot} onChange={(next) => void ctx.updateOrganizeByDevice(next)} />
        </Row>
        <Row title={t("遇到同名文件")}><PlannedTag /></Row>
        <Row title={t("收完之后")}><PlannedTag /></Row>
      </Group>
      <Group title={t("来件规则")} foot={policy === "block_all" ? t("现在拒收所有来件，去「这台电脑」或这里改回来。") : t("对所有可信设备生效；没配对的设备发来的总是先问你。")}>
        <Row title={t("可信设备发来的东西")}>
          {policy === "block_all"
            ? <button type="button" className="btn" disabled={busy} onClick={() => void ctx.updateReceivePolicy("always_ask")}>{t("恢复收件")}</button>
            : <Seg label={t("可信设备发来的东西")} items={[["ask", t("每次问我")], ["auto", t("直接收下")]] as const} value={askNew} disabled={busy} onChange={(next) => void ctx.updateReceivePolicy(next === "auto" ? "auto_accept_trusted" : "always_ask")} />}
        </Row>
        <Row title={t("拒收所有来件")}>
          <Switch on={policy === "block_all"} label={t("拒收所有来件")} disabled={busy} onChange={(next) => void ctx.updateReceivePolicy(next ? "block_all" : "always_ask")} />
        </Row>
        <Row title={t("超过 2 GB 的总是先问我")}><PlannedTag /></Row>
        <Row title={t("收到文字时复制到剪贴板")}>
          <Switch on={ctx.autoCopyTextSnippets} label={t("收到文字时复制到剪贴板")} onChange={ctx.setTextSnippetAutoCopy} />
        </Row>
      </Group>
      <Group title={t("资料包")}>
        <Row title={t("先放进导入区，确认后再导入")}><AlwaysTag /></Row>
        <Row title={t("导入区")} sub={staged.length ? t("{n} 个资料包等你确认", { n: staged.length }) : t("没有资料包")}>
          <button type="button" className="btn" disabled={!stageDir} onClick={() => { if (stageDir) void ctx.openPath(stageDir); }}>{t("打开")}</button>
        </Row>
      </Group>
      <Group title={t("可靠性")}>
        <Row title={t("完整性校验")} sub="SHA-256"><AlwaysTag /></Row>
        <Row title={t("断点续传")}><AlwaysTag /></Row>
      </Group>
    </>
  );
}
