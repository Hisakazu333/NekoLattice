/* 设置 · 隐私与安全、存储：照原型 PANE_BODY.privacy / storage。
   清空记录走宿主 clear_transfer_history（先确认）；收件目录可以直接打开，导入区的资料包见 BundlesGroup。
   宿主还没有占用统计、续传临时文件清理和记录保留期，这几项标「规划中」，不显示示例数字。 */
import { useState } from "react";
import { useAppContext } from "../context/AppContext";
import { isActiveTransfer } from "../shell/model";
import { FolderTile } from "../ui/icons";
import { Group, PlannedTag, Row } from "../ui/lattice";
import { ConfirmRow, OkRow } from "./parts";
import { BundlesGroup } from "./BundlesGroup";

export function PrivacyPane() {
  const ctx = useAppContext();
  const { t } = ctx;
  const [confirmedIds, setConfirmedIds] = useState<string[] | null>(null);
  const busy = !!ctx.busy || isActiveTransfer(ctx.sendTransferStatus) || isActiveTransfer(ctx.receiveTransferStatus);

  const clear = async () => {
    if (confirmedIds && !busy && await ctx.clearTransferHistory(confirmedIds)) setConfirmedIds(null);
  };

  return (
    <>
      <Group title={t("记录")}>
        <Row title={t("保留多久")}><PlannedTag /></Row>
        {confirmedIds
          ? (
            <ConfirmRow
              title={t("清空 {n} 条传输记录？", { n: confirmedIds.length })}
              sub={t("已经收到的文件不受影响，清空后不能恢复")}
              yes={t("清空记录")}
              busy={busy}
              onNo={() => setConfirmedIds(null)}
              onYes={() => void clear()}
            />
          )
          : (
            <Row title={t("清空记录")} sub={t("已经收到的文件不受影响")}>
              <button type="button" className="btn" disabled={!ctx.transfers.length || busy} onClick={() => setConfirmedIds(ctx.transfers.map(item => item.id))}>{t("清空…")}</button>
            </Row>
          )}
      </Group>
      <Group title={t("隐私说明")}>
        <OkRow title={t("无需云账号")} />
        <OkRow title={t("不收集使用数据和崩溃报告")} />
        <OkRow title={t("配对前核对两边的配对码")} sub={t("可在记录中查看每次传输的加密状态")} />
        <OkRow title={t("中继只转发密文")} sub={t("n0 能看到 IP 和连接时间")} />
        <OkRow title={t("检查更新只读 GitHub 上的版本号")} sub={t("会访问 api.github.com，可在「关于」里关掉自动检查")} />
      </Group>
    </>
  );
}

export function StoragePane() {
  const ctx = useAppContext();
  const { t } = ctx;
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
        <Row title={t("续传临时文件")}><PlannedTag /></Row>
      </Group>
      <BundlesGroup />
      <Group title={t("以后")}>
        <Row title={t("占用统计")}><PlannedTag /></Row>
        <Row title={t("自动清理续传临时文件")}><PlannedTag /></Row>
      </Group>
    </>
  );
}
