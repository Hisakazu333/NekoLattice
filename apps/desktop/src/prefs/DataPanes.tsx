/* 设置 · 隐私与安全、存储：照原型 PANE_BODY.privacy / storage。
   清空记录走宿主 clear_transfer_history（先确认）；收件目录和资料包导入区可以直接打开。
   宿主还没有占用统计、续传临时文件清理和记录保留期，这几项标「规划中」，不显示示例数字。 */
import { useState } from "react";
import { useAppContext } from "../context/AppContext";
import { FolderTile } from "../ui/icons";
import { Group, PlannedTag, Row } from "../ui/lattice";
import { ConfirmRow, OkRow, stagingDir } from "./parts";

export function PrivacyPane() {
  const ctx = useAppContext();
  const { t } = ctx;
  const [confirming, setConfirming] = useState(false);
  const count = ctx.transfers.length;

  const clear = async () => {
    await ctx.clearTransferHistory();
    setConfirming(false);
  };

  return (
    <>
      <Group title={t("记录")}>
        <Row title={t("保留多久")}><PlannedTag /></Row>
        {confirming
          ? (
            <ConfirmRow
              title={t("清空 {n} 条传输记录？", { n: count })}
              sub={t("已经收到的文件不受影响，清空后不能恢复")}
              yes={t("清空记录")}
              busy={ctx.busy === "history"}
              onNo={() => setConfirming(false)}
              onYes={() => void clear()}
            />
          )
          : (
            <Row title={t("清空记录")} sub={t("已经收到的文件不受影响")}>
              <button type="button" className="btn" disabled={!count} onClick={() => setConfirming(true)}>{t("清空…")}</button>
            </Row>
          )}
      </Group>
      <Group title={t("NekoLattice 不做的事")}>
        <OkRow title={t("不连接云服务，没有账号")} />
        <OkRow title={t("不收集使用数据和崩溃报告")} />
        <OkRow title={t("文件内容端到端加密")} sub={t("收件前先核对对方的设备钥匙")} />
        <OkRow title={t("中继只转发密文")} sub={t("n0 能看到 IP 和连接时间")} />
        <OkRow title={t("检查更新只读 GitHub 上的版本号")} sub={t("会访问 api.github.com，可在「关于」里关掉自动检查")} />
      </Group>
    </>
  );
}

export function StoragePane() {
  const ctx = useAppContext();
  const { t } = ctx;
  const staged = ctx.stagedBundles.filter((bundle) => bundle.staging_status === "saved");
  const stageDir = stagingDir(ctx.stagedBundles[0]?.staging_path);

  return (
    <>
      <Group title={t("明细")}>
        <div className="row">
          <div className="row-lead">
            <FolderTile />
            <div className="row-main"><strong>{t("收到的文件")}</strong><span className="mono">{ctx.receiveDir || "—"}</span></div>
          </div>
          <button type="button" className="btn" disabled={!ctx.receiveDir} onClick={() => void ctx.openPath(ctx.receiveDir)}>{t("打开所在文件夹")}</button>
        </div>
        <Row title={t("资料包导入区")} sub={staged.length ? t("{n} 个资料包", { n: staged.length }) : t("没有资料包")}>
          <button type="button" className="btn" disabled={!stageDir} onClick={() => { if (stageDir) void ctx.openPath(stageDir); }}>{t("打开")}</button>
        </Row>
        <Row title={t("续传临时文件")}><PlannedTag /></Row>
      </Group>
      <Group title={t("以后")}>
        <Row title={t("占用统计")}><PlannedTag /></Row>
        <Row title={t("自动清理续传临时文件")}><PlannedTag /></Row>
      </Group>
    </>
  );
}
