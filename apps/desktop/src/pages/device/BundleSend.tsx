/* 设备页「发资料包」：把一个文件夹打包成资料包（宿主 create_manual_bundle）直接发给这台设备。
   对方收到后先放进导入区，在「等你决定」里确认后才导入；类型决定对方导入到哪里。 */
import { useAppContext } from "../../context/AppContext";
import type { DeviceDto } from "../../types";
import { FolderTile } from "../../ui/icons";
import { Row, Select } from "../../ui/lattice";

const BUNDLE_TYPES = [
  ["skill", "Skill"],
  ["session", "会话"],
  ["workspace", "工作区"],
  ["agent_profile", "Agent 配置"],
  ["config_snapshot", "配置快照"]
] as const;

export function BundleSendCard({ target, name, onClose }: { target: DeviceDto; name: string; onClose: () => void }) {
  const ctx = useAppContext();
  const { t } = ctx;
  const source = ctx.manualBundleSourcePath;
  const busy = ctx.busy === "pick-folders" || ctx.busy === "scan" || ctx.busy === "send";
  const types = BUNDLE_TYPES.map(([value, label]) => [value, t(label)] as const);

  const submit = async () => {
    const bundle = await ctx.createManualBundleForSend();
    if (!bundle) return;
    await ctx.sendDroppedPathsTo(target, [bundle.staging_path]);
    onClose();
  };

  return (
    <section className="group">
      <div className="group-h">
        <h2>{t("发资料包给 {name}", { name })}</h2>
        <button type="button" className="btn btn--plain" onClick={onClose}>{t("取消")}</button>
      </div>
      <div className="list">
        <div className="row">
          <div className="row-lead">
            <FolderTile />
            <div className="row-main"><strong>{t("来源文件夹")}</strong><span className="mono">{source || t("还没选")}</span></div>
          </div>
          <button type="button" className="btn" disabled={busy} onClick={() => void ctx.chooseManualBundleSourceDir()}>{source ? t("更换…") : t("选择文件夹…")}</button>
        </div>
        <Row title={t("类型")} sub={t("决定对方导入到哪里")}>
          <Select label={t("类型")} value={ctx.manualBundleType} options={types} onChange={ctx.setManualBundleType} />
        </Row>
        <Row title={t("名称")}>
          <label>
            <span className="sr">{t("名称")}</span>
            <input className="input input--text" value={ctx.manualBundleDisplayName} maxLength={64} onChange={(event) => ctx.setManualBundleDisplayName(event.target.value)} />
          </label>
        </Row>
        <Row title={t("对方先放进导入区，确认后才导入")}>
          <button type="button" className="btn btn--primary" disabled={!source || busy} onClick={() => void submit()}>{t("打包并发送")}</button>
        </Row>
      </div>
    </section>
  );
}
