/* 引导自己的几块面板：建文件夹、回看走过的一步、等对方发第一个过来、收尾。别的步骤和配对页共用 link/panels.tsx。 */
import { useAppContext } from "../../context/AppContext";
import type { DeviceView } from "../../shell/model";
import { fmt } from "../../shell/model";
import { useNav } from "../../shell/nav";
import type { PendingReceiveOfferDto, TransferStatusDto } from "../../types";
import { Ic, Pix, Thumb } from "../../ui/icons";
import { cx } from "../../ui/lattice";
import { sameFingerprint } from "../device/deviceData";
import { Panel, ReceivePanel } from "../link/panels";
import { GUIDE_STEPS, canOpen, stepPassed, stepsDone, type GuideFacts, type GuideStep, type StepId } from "./guide";

const STEP_LOOK: Record<StepId, readonly [icon: string, label: string]> = {
  folder: ["folderOpen", "文件夹"], receive: ["inbox", "收件"], find: ["device", "设备"],
  pair: ["link", "配对"], send: ["up", "发送"], get: ["down", "收到"]
};

/** 六步一字排开：走完的打勾，正在走的在闪；走过的能点回去看 */
export function StepRail({ step, facts, onOpen }: { step: GuideStep; facts: GuideFacts; onOpen: (step: StepId) => void }) {
  const { t } = useAppContext();
  return (
    <ol className="gd-steps" aria-label={t("完成 {n} / {total}", { n: stepsDone(facts), total: GUIDE_STEPS.length })}>
      {GUIDE_STEPS.map((id) => {
        const [icon, label] = STEP_LOOK[id];
        const passed = stepPassed(id, facts);
        const now = id === step;
        return (
          <li key={id} className={cx(passed && "is-done", now && "is-now")}>
            <button type="button" aria-current={now ? "step" : undefined} disabled={!canOpen(id, facts)} onClick={() => onOpen(id)}>
              <span className="gd-tile" key={String(passed)}><Pix name={passed ? "check" : icon} p={2} /></span>
              <span className="gd-label">{t(label)}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

export function FolderPanel({ ready, onCreate, onMove, onNext }: { ready: boolean; onCreate: () => void; onMove: () => void; onNext: () => void }) {
  const ctx = useAppContext();
  const { t } = ctx;
  const busy = ctx.busy !== null || !ctx.snapshot;
  const elsewhere = (
    <button type="button" className={ready ? "btn btn--plain lg" : "btn lg"} disabled={busy || ctx.receiveInFlight} onClick={onMove}>
      {t("换个位置…")}
    </button>
  );
  if (!ready) return (
    <Panel title={t("先建一个文件夹，收到的都放这里")}>
      <button type="button" className="btn btn--primary lg" disabled={busy} onClick={onCreate}>{t("建好它")}</button>
      {elsewhere}
    </Panel>
  );
  return (
    <Panel title={t("文件夹建好了")}>
      <button type="button" className="btn btn--primary lg" onClick={onNext}>{t("下一步")}</button>
      <button type="button" className="btn lg" onClick={() => void ctx.openPath(ctx.receiveDir)}>{t("打开文件夹")}</button>
      {elsewhere}
    </Panel>
  );
}

/** 回看已经做到的一步：说清现在的真实状态，点「下一步」接着往后翻 */
export function PassedPanel({ step, name, onNext }: { step: Exclude<StepId, "folder">; name: string; onNext: () => void }) {
  const { t } = useAppContext();
  const title = {
    receive: t("正在收件"), find: t("找到了 {name}", { name }), pair: t("和 {name} 配对好了", { name }),
    send: t("{name} 收到了", { name }), get: t("已收到")
  }[step];
  return <Panel title={title}><button type="button" className="btn btn--primary lg" onClick={onNext}>{t("下一步")}</button></Panel>;
}

/** 换对方发一个过来：收件关着先打开；来件就在这里收下，身份对不上的送去「进行中」细看 */
export function GetPanel({ peer, offer, taking }: { peer: DeviceView; offer: PendingReceiveOfferDto | null; taking: TransferStatusDto | null }) {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  if (offer) {
    const known = offer.security_mode === "authenticated_encrypted_session" && !!offer.sender_public_key_fingerprint
      && sameFingerprint(offer.sender_public_key_fingerprint, peer.fingerprint);
    const busy = ctx.busy === "receive";
    return (
      <>
        <h1>{t("{name} 想发给你", { name: peer.name })}</h1>
        <FileChip name={offer.root_name} bytes={offer.total_bytes} />
        <div className="gd-actions">
          {known
            ? <button type="button" className="btn btn--primary lg" disabled={busy} onClick={() => void ctx.respondReceiveOffer(true)}>{t("接收")}</button>
            : <button type="button" className="btn btn--primary lg" onClick={() => nav.go("activity")}><Ic name="alert" size="sm" />{t("看看怎么办")}</button>}
          <button type="button" className="btn lg" disabled={busy} onClick={() => void ctx.respondReceiveOffer(false)}>{t("拒绝")}</button>
        </div>
      </>
    );
  }
  if (taking) return (
    <Panel title={taking.root_name?.trim() || t("文件")}>
      <button type="button" className="btn lg" disabled={ctx.busy === "cancel-transfer"} onClick={() => void ctx.cancelCurrentTransfer("receive")}>{t("取消")}</button>
    </Panel>
  );
  if (!ctx.receiveSession) return <ReceivePanel />;
  return (
    <Panel title={t("让 {name} 也发一个过来", { name: peer.name })}>
      <button type="button" className="btn lg" onClick={() => nav.go(`dev:${peer.id}`)}>{t("先到这里")}</button>
    </Panel>
  );
}

function FileChip({ name, bytes }: { name: string; bytes: number }) {
  return <div className="gd-file"><Thumb name={name} size="sm" /><span title={name}>{name}</span><small className="num">{fmt(bytes)}</small></div>;
}

export function DonePanel({ peer }: { peer: DeviceView }) {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  return (
    <Panel title={t("连好了")}>
      <button type="button" className="btn btn--primary lg" onClick={() => void ctx.openPath(ctx.receiveDir)}>{t("打开文件夹")}</button>
      <button type="button" className="btn lg" onClick={() => nav.go(`dev:${peer.id}`)}>{t("打开 {name}", { name: peer.name })}</button>
      <button type="button" className="btn btn--plain lg" onClick={() => nav.go("remote")}>{t("远程工作区")}</button>
    </Panel>
  );
}
