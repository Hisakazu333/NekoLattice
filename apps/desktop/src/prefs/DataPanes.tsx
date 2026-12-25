/* 隐私设置与存储。目录统计和可清理的断点文件分别从宿主读取。 */
import { useState } from "react";
import { useAppContext } from "../context/AppContext";
import { isActiveTransfer } from "../shell/model";
import { FolderTile } from "../ui/icons";
import { Group, Row, Seg } from "../ui/lattice";
import { ConfirmRow, OkRow } from "./parts";
import { PartialCleanup } from "./PartialCleanup";
import { BundlesGroup } from "./BundlesGroup";
import { invokeCommand } from "../tauri";
import { errorMessage } from "../context/helpers";
import { formatBytes } from "../transferProgress";

export function PrivacyPane() {
  const ctx = useAppContext();
  const { t } = ctx;
  const [confirmedIds, setConfirmedIds] = useState<string[] | null>(null);
  const [retention, setRetention] = useState<30 | 90 | null>(null);
  const [saving, setSaving] = useState(false);
  const policy = ctx.snapshot?.history_retention_days ?? 0;
  const busy = saving || !!ctx.busy || isActiveTransfer(ctx.sendTransferStatus) || isActiveTransfer(ctx.receiveTransferStatus);

  const saveRetention = async (days: 0 | 30 | 90) => {
    if (busy) return;
    setSaving(true);
    ctx.setError(null);
    try {
      await invokeCommand("set_history_retention", { days });
      setRetention(null);
      await Promise.all([ctx.refreshSnapshot(), ctx.refreshTransfers()]);
    } catch (cause) {
      ctx.setError(errorMessage(cause));
    } finally {
      setSaving(false);
    }
  };

  const clear = async () => {
    if (confirmedIds && !busy && await ctx.clearTransferHistory(confirmedIds)) setConfirmedIds(null);
  };

  return (
    <>
      <Group title={t("记录")}>
        <Row title={t("保留多久")} sub={ctx.snapshot && t("最多保留 {n} 条记录", { n: ctx.snapshot.history_limit })}>
          <Seg
            label={t("保留多久")}
            items={[["0", t("不按天清理")], ["30", t("30 天")], ["90", t("90 天")]]}
            value={String(policy)}
            disabled={!ctx.snapshot || busy || !!confirmedIds || !!retention}
            onChange={next => {
              if (next === "0") void saveRetention(0);
              else setRetention(next === "30" ? 30 : 90);
            }}
          />
        </Row>
        {retention && (
          <ConfirmRow
            title={t("自动清理超过 {days} 天的记录？", { days: retention })}
            sub={t("已经收到的文件不受影响，清空后不能恢复")}
            yes={t("保存")}
            busy={busy}
            onNo={() => { if (!saving) setRetention(null); }}
            onYes={() => void saveRetention(retention)}
          />
        )}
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
              <button type="button" className="btn" disabled={!ctx.transfers.length || busy || !!retention} onClick={() => setConfirmedIds(ctx.transfers.map(item => item.id))}>{t("清空…")}</button>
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
  const [revision, setRevision] = useState(0);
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
        <UsageRows key={ctx.receiveDir + ":" + revision} />
      </Group>
      <PartialCleanup key={ctx.receiveDir} invalidate={() => setRevision(n => n + 1)} />
      <BundlesGroup />
    </>
  );
}

interface FolderUsage {
  files: number;
  bytes: number;
  partial_files: number;
  partial_bytes: number;
  samples: { relative_path: string; bytes: number }[];
  incomplete: boolean;
}

function UsageRows() {
  const { t, snapshot } = useAppContext();
  const [usage, setUsage] = useState<FolderUsage | null>(null);
  const [error, setError] = useState("");
  const [scanning, setScanning] = useState(false);
  const scan = async () => {
    if (scanning) return;
    setScanning(true);
    setError("");
    setUsage(null);
    try {
      setUsage(await invokeCommand<FolderUsage>("receive_folder_usage"));
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setScanning(false);
    }
  };
  const size = (n: number, bytes: number) => `${t("{n} 个文件", { n })} · ${formatBytes(bytes)}`;
  return (
    <>
      <Row title={t("占用统计")} sub={
        <span role="status">
          {error ? t(error) : scanning ? t("正在统计收件目录") : usage
            ? [size(usage.files, usage.bytes), usage.incomplete && t("只统计了部分文件")].filter(Boolean).join(" · ")
            : t("统计目录内的文件大小，不跟随链接")}
        </span>
      }>
        <button className="btn" type="button" disabled={!snapshot || scanning} onClick={() => void scan()}>
          {error ? t("重试") : usage ? t("重新统计") : t("统计")}
        </button>
      </Row>
      {usage && <Row title={t("带续传后缀的文件")} sub={size(usage.partial_files, usage.partial_bytes)} />}
      {!!usage?.partial_files && (
        <div className="row stack">
          <details className="usage-samples">
            <summary>{t("按后缀识别，最多显示 10 项")}</summary>
            {usage.samples.map((file, index) => (
              <div key={index} className="mono">
                <bdi>{file.relative_path}</bdi>
                <span>{formatBytes(file.bytes)}</span>
              </div>
            ))}
          </details>
        </div>
      )}
    </>
  );
}
