/* 开始使用：第一次打开时，在这一页里从「打开收件」一直走到「发出第一个文件」，中途不跳走。
   四步都读真实状态（welcome/guide.ts），不预先打勾。连到哪了由上面的连线台演出来，下面只有一句话和一个按钮。
   对方先发来配对请求时，也直接在这里核对和接受。 */
import { useEffect, useRef } from "react";
import { useAppContext } from "../context/AppContext";
import { buildDevices, isActiveTransfer } from "../shell/model";
import { useNav } from "../shell/nav";
import { progressPercent } from "../transferProgress";
import { cx } from "../ui/lattice";
import { sendTo } from "./device/deviceData";
import { LinkStage } from "./link/LinkStage";
import { DonePanel, FindPanel, PairPanel, ReceivePanel, SendPanel } from "./link/panels";
import { usePairing } from "./link/usePairing";
import { guideFacts } from "./welcome/facts";
import { GUIDE_STEPS, guideStep, linkKind, settleGuide, stepsDone } from "./welcome/guide";

/** 连线台画的是什么，用一句话说给读屏的人 */
const STATUS = {
  off: "收件已关", search: "正在找附近的设备…", found: "在附近 · 未配对", code: "核对两边的配对码",
  linked: "已配对", away: "离线", send: "正在传", done: "已送达 · SHA-256 已校验"
} as const;

export function WelcomePage() {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const pairing = usePairing();

  const trusted = buildDevices(ctx.trustedDevices, ctx.nearbyDevices);
  const friend = pairing.incoming || pairing.asking ? null
    : pairing.picked ? trusted.find((device) => device.id === pairing.picked) ?? null
      : trusted.find(device => device.online) ?? trusted[0] ?? null;
  const facts = guideFacts(ctx, friend?.trusted ?? null);
  const step = pairing.asking || pairing.incoming ? "pair" : guideStep(facts);
  const done = stepsDone(step);

  const transfer = friend ? sendTo(ctx, friend.id) : null;
  const sending = isActiveTransfer(transfer) ? transfer : null;
  const pct = sending ? progressPercent(sending) : 0;
  const code = step === "pair" ? pairing.code : null;
  const mode = linkKind(step, { code: code !== null, online: Boolean(friend?.online), sending: sending !== null });

  const peer = friend ? { name: friend.name, art: friend.art } : pairing.peer;

  // 配对过就算了结，下次启动不再自动停在这一页
  useEffect(() => { if (facts.paired) settleGuide(); }, [facts.paired]);

  // 换到下一步时上一步的按钮就没了：焦点掉回页面开头的话，把它带到新的一步
  const panel = useRef<HTMLElement>(null);
  const shown = useRef(step);
  useEffect(() => {
    if (shown.current === step) return;
    shown.current = step;
    if (document.activeElement === document.body) panel.current?.focus({ preventScroll: true });
  }, [step]);

  return (
    <div className="page guide">
      <LinkStage mode={mode} peer={peer} code={code} pct={pct} status={t(mode === "off" && facts.receiving ? "附近发现已关" : STATUS[mode])} dropId={step === "send" && friend?.online ? friend.id : undefined}>
        {!facts.paired && (
          <button type="button" className="btn btn--plain gd-skip" onClick={() => { settleGuide(); nav.go("self"); }}>{t("跳过")}</button>
        )}
      </LinkStage>

      <div className="gd-steps" role="img" aria-label={t("完成 {n} / {total}", { n: done, total: GUIDE_STEPS.length })}>
        {GUIDE_STEPS.map((id, index) => <i key={id} className={cx(index < done && "is-done", id === step && "is-now")} />)}
      </div>

      <section className="gd-panel" key={`${step}${mode === "code"}${sending !== null}`} ref={panel} tabIndex={-1}>
        {step === "receive" && <ReceivePanel />}
        {step === "find" && <FindPanel />}
        {step === "pair" && <PairPanel devices={pairing.nearby} target={pairing.target} asking={pairing.asking} onPick={pairing.setPicked} onAsk={(device) => void pairing.ask(device)} />}
        {step === "send" && friend && <SendPanel peer={friend} sending={sending} />}
        {step === "done" && friend && <DonePanel peer={friend} />}
      </section>
    </div>
  );
}
