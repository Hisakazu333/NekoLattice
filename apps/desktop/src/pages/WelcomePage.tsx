/* 开始使用：第一次打开时，在这一页里从「建文件夹」一直走到「收到第一个文件」，中途不跳走。
   六步都读真实状态（welcome/guide.ts），不预先打勾。走到哪了由上面的连线台演出来，下面只有一句话和一个按钮。
   走过的步骤能点回去看；设置里点「再看一遍」（tour）就从第一步翻起。
   对方先发来配对请求或文件时，也直接在这里核对、接收。 */
import { useEffect, useRef, useState } from "react";
import { settleGuide } from "../context/firstRun";
import { useAppContext } from "../context/AppContext";
import { buildDevices, isActiveTransfer } from "../shell/model";
import { useNav } from "../shell/nav";
import { progressPercent } from "../transferProgress";
import { receivingFrom, sendTo, tildePath } from "./device/deviceData";
import { LinkStage } from "./link/LinkStage";
import { FindPanel, PairPanel, ReceivePanel, SendPanel } from "./link/panels";
import { STAGE_STATUS } from "./link/status";
import { usePairing } from "./link/usePairing";
import { guideFacts, guideFriend } from "./welcome/facts";
import { guideStep, linkKind, nextStep, stepPassed, type StepId } from "./welcome/guide";
import { DonePanel, FolderPanel, GetPanel, PassedPanel, StepRail } from "./welcome/panels";

/** 这次打开应用后，有没有从文件夹那一步走过来；走过就不再从头放 */
let walked = false;

export function WelcomePage({ tour = false }: { tour?: boolean }) {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const pairing = usePairing();

  const trusted = buildDevices(ctx.trustedDevices, ctx.nearbyDevices);
  const friend = pairing.incoming || pairing.asking ? null
    : (pairing.picked && trusted.find((device) => device.id === pairing.picked)) || guideFriend(trusted);
  const facts = guideFacts(ctx, friend?.trusted ?? null);
  const real = guideStep(facts);

  // 正在回看的那一步；null 就跟着真实进度走
  const [seen, setSeen] = useState<StepId | null>(() => (tour || (!walked && !friend) ? "folder" : null));
  // 都走完时最后一步就是收尾那一幕
  const open = (id: StepId) => setSeen(id === real || (id === "get" && real === "done") ? null : id);

  const transfer = friend ? sendTo(ctx, friend.id) : null;
  const sending = isActiveTransfer(transfer) ? transfer : null;
  const offer = friend && ctx.pendingReceiveOffer?.sender_device_id === friend.id ? ctx.pendingReceiveOffer : null;
  const taking = friend && !offer ? receivingFrom(ctx, friend.id) : null;

  // 对方正等着核对或等着收：不管看到哪一步，先把这件事摆出来
  const step = pairing.asking || pairing.incoming ? "pair" : (offer || taking) && !sending ? "get" : seen ?? real;
  const passed = step !== real && stepPassed(step, facts) && !offer && !taking;
  // 建好以后先停在这一步，让人看清文件夹在哪，再点下一步
  const create = () => { setSeen("folder"); void ctx.createReceiveDir(); };
  const move = () => { setSeen("folder"); void ctx.chooseReceiveDir(); };
  const next = () => {
    if (step === "done") return;
    if (step === "folder") walked = true;
    setSeen(nextStep(step, facts));
  };

  const code = step === "pair" ? pairing.code : null;
  const mode = linkKind(step, {
    code: code !== null, online: Boolean(friend?.online), sending: sending !== null,
    taking: taking !== null, closed: !facts.receiving, passed
  });
  const pct = mode === "take" && taking ? progressPercent(taking) : mode === "send" && sending ? progressPercent(sending) : 0;
  // 回看「打开收件」时还没说到对方，对面只留一个影子
  const peer = step === "folder" || (step === "receive" && passed) ? null
    : friend ? { name: friend.name, art: friend.art } : pairing.peer;

  // 配对过就算了结，下次启动不再自动停在这一页
  useEffect(() => { if (facts.paired) settleGuide(); }, [facts.paired]);

  // 换到下一步时上一步的按钮就没了：焦点掉回页面开头的话，把它带到新的一步
  const scene = `${step}${passed}${mode === "code"}${sending !== null}${offer !== null}${taking !== null}${step === "folder" && facts.folder}`;
  const panel = useRef<HTMLElement>(null);
  const shown = useRef(scene);
  useEffect(() => {
    if (shown.current === scene) return;
    shown.current = scene;
    if (document.activeElement === document.body) panel.current?.focus({ preventScroll: true });
  }, [scene]);

  const status = mode === "folder" ? (facts.folder ? "文件夹建好了" : "先建一个文件夹，收到的都放这里")
    : mode === "off" && facts.receiving ? "附近发现已关" : STAGE_STATUS[mode];

  return (
    <div className="page guide">
      <LinkStage
        mode={mode} peer={peer} code={code} pct={pct} status={t(status)}
        built={facts.folder} cheers={Number(facts.sent) + Number(facts.got)}
        onHome={facts.folder && step !== "folder" ? () => void ctx.openPath(ctx.receiveDir) : undefined}
        onFolder={() => { if (facts.folder) void ctx.openPath(ctx.receiveDir); else create(); }}
        dropId={step === "send" && friend?.online ? friend.id : undefined}
      >
        {step === "folder" && <span className="gd-path mono" title={ctx.receiveDir}>{tildePath(ctx.receiveDir)}</span>}
        {!facts.paired && (
          <button type="button" className="btn btn--plain gd-skip" onClick={() => { settleGuide(); nav.go("self"); }}>{t("跳过")}</button>
        )}
      </LinkStage>

      <StepRail step={step} facts={facts} onOpen={open} />

      <section className="gd-panel" key={scene} ref={panel} tabIndex={-1}>
        {step === "folder" ? <FolderPanel ready={facts.folder} onCreate={create} onMove={move} onNext={next} />
          : step === "done" ? friend && <DonePanel peer={friend} />
            : passed ? <PassedPanel step={step} name={peer?.name ?? ""} onNext={next} />
              : step === "receive" ? <ReceivePanel />
                : step === "find" ? <FindPanel />
                  : step === "pair" ? <PairPanel devices={pairing.nearby} target={pairing.target} asking={pairing.asking} onPick={pairing.setPicked} onAsk={(device) => void pairing.ask(device)} />
                    : friend && (step === "send" ? <SendPanel peer={friend} sending={sending} /> : <GetPanel peer={friend} offer={offer} taking={taking} />)}
      </section>
    </div>
  );
}
