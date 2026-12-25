/* 资料包与普通附件用同一份发送清单。只打包时不会触发发送。 */
import { useAppContext } from "../../context/AppContext";
import type { ManualBundleCreateDto } from "../../types";
import type { BundleFields } from "../../context/sendDraft";
import { FolderTile } from "../../ui/icons";
import { Row, Select } from "../../ui/lattice";

const BUNDLE_TYPES = [
  ["skill", "Skill"],
  ["session", "会话"],
  ["workspace", "工作区"],
  ["agent_profile", "Agent 配置"],
  ["config_snapshot", "配置快照"]
] as const;

export function BundleSendCard({ fields, onSend }: {
  fields: BundleFields; onSend?: (bundle: ManualBundleCreateDto, confirmedAt: number) => void;
}) {
  const { composer, dragDropReady, t } = useAppContext();
  const { picking, problem } = composer;
  const patch = (change: Partial<BundleFields>) => composer.patch({ bundle: { ...fields, ...change } });
  const close = () => composer.patch({ bundle: null });
  const pack = async (send: boolean) => {
    const confirmedAt = Date.now();
    const bundle = await composer.createManualBundleForSend();
    if (!bundle) return;
    if (send && onSend) onSend(bundle, confirmedAt);
    else composer.appendBundle(bundle);
  };
  const types = BUNDLE_TYPES.map(([value, label]) => [value, t(label)] as const);
  return (
    <section className="bundle-editor">
      <div className="row">
        <div className="row-lead">
          <FolderTile />
          <div className="row-main"><strong>{t("来源文件夹")}</strong>
            <span className="mono" title={fields.folder}>{fields.folder || t(dragDropReady ? "请拖入一个文件夹" : "还没选")}</span></div>
        </div>
        <button type="button" data-initial className="btn" disabled={picking}
          onClick={() => void composer.chooseManualBundleSourceDir()}>{t(fields.folder ? "更换…" : "选择来源目录")}</button>
      </div>
      <Row title={t("类型")} sub={t("决定对方导入到哪里")}>
        <Select label={t("类型")} value={fields.type} options={types} onChange={type => patch({ type })} />
      </Row>
      <Row title={t("名称")}>
        <input className="input input--text" aria-label={t("名称")} value={fields.name} maxLength={64}
          disabled={picking} onChange={event => patch({ name: event.target.value })} />
      </Row>
      <Row title={t("来源应用")}>
        <input className="input input--text" aria-label={t("来源应用")} value={fields.sourceApp} maxLength={64}
          placeholder="NekoLattice" disabled={picking} onChange={event => patch({ sourceApp: event.target.value })} />
      </Row>
      <p className="group-foot">{t("对方先放进导入区，确认后才导入")}</p>
      {problem && <p className="state-bad" role="alert">{t(problem)}</p>}
      <div className="confirm-actions">
        <button type="button" className="btn btn--plain" disabled={picking} onClick={close}>{t("返回")}</button>
        <button type="button" className={onSend ? "btn" : "btn btn--primary"} disabled={!fields.folder || picking}
          onClick={() => void pack(false)}>{t("加入发送清单")}</button>
        {onSend && <button type="button" className="btn btn--primary" disabled={!fields.folder || picking}
          onClick={() => void pack(true)}>{t("打包并发送")}</button>}
      </div>
    </section>
  );
}
