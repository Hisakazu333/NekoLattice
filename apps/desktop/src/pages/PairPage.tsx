/* 配对页：和引导页同一座连线台，两条路。
   在附近（pair，或指定一台 near:<id>）：找设备 → 核对配对码 → 连上；
   用收件码（不在同一个网络，或不想配对）：贴上对方的码 → 认出是谁、走不走中继 → 拨过去 → 发一次。 */
import { useState } from "react";
import { useAppContext } from "../context/AppContext";
import { pickForDraft } from "../shell/actions";
import { buildDevices } from "../shell/model";
import { useNav } from "../shell/nav";
import { Seg } from "../ui/lattice";
import { LinkStage } from "./link/LinkStage";
import { FindPanel, Panel, PairPanel, ReceivePanel } from "./link/panels";
import { usePairing } from "./link/usePairing";
import { CodePanel, useCodeLink } from "./pair/CodeLink";
import { guideFacts } from "./welcome/facts";
import { guideStep, linkKind } from "./welcome/guide";

type Way = "near" | "code";
/** 连线台画的是什么，用一句话说给读屏的人 */
const STATUS = {
  off: "收件已关", search: "正在找附近的设备…", found: "在附近 · 未配对", code: "核对两边的配对码",
  linked: "已配对", away: "离线", send: "正在传", done: "已送达 · SHA-256 已校验",
  key: "等你贴上收件码", dial: "正在连对方"
} as const;

export function PairPage({ nearbyId, startWithCode }: { nearbyId?: string; startWithCode?: boolean }) {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const [way, setWay] = useState<Way>(startWithCode ? "code" : "near");
  const pairing = usePairing(nearbyId ?? null);
  const link = useCodeLink();

  // 这一页只认这次配对的那台：配好了就停在「连上了」，不会跳去别的设备
  const friend = pairing.incoming ? null : buildDevices(ctx.trustedDevices, ctx.nearbyDevices).find((device) => device.id === pairing.picked) ?? null;
  const step = pairing.asking || pairing.incoming ? "pair" : guideStep({ ...guideFacts(ctx), paired: friend !== null, sent: false });
  const near = linkKind(step, { code: pairing.code !== null, online: Boolean(friend?.online), sending: false });
  // 别的设备发来配对请求时，先把它摆到台上：那边在等人核对
  const byCode = way === "code" && !(ctx.pendingPairingRequest && link.outcome !== "going");

  const stage = byCode
    ? { mode: link.mode, peer: link.peer, pct: link.pct, hub: link.ticket?.relay ?? false, status: t(link.ticket && link.mode === "found" ? "收件码格式正确" : STATUS[link.mode]) }
    : { mode: near, peer: friend ? { name: friend.name, art: friend.art } : pairing.peer, code: step === "pair" ? pairing.code : null, status: t(near === "off" && ctx.receiveSession ? "附近发现已关" : STATUS[near]), dropId: friend?.online ? friend.id : undefined };
  const scene = byCode ? `code${link.mode}${link.outcome}` : `near${step}${near === "code"}`;

  return (
    <div className="page guide">
      <LinkStage {...stage}>
        <div className="gd-ways">
          <Seg<Way> label={t("怎么连")} items={[["near", t("在附近")], ["code", t("用收件码")]]} value={byCode ? "code" : "near"} disabled={link.picking || link.outcome === "going" || pairing.asking || !!pairing.incoming} onChange={setWay} />
        </div>
      </LinkStage>
      <section className="gd-panel" key={scene} tabIndex={-1}>
        {byCode ? <CodePanel link={link} /> : (
          <>
            {step === "receive" && <ReceivePanel />}
            {step === "find" && <FindPanel onCode={() => setWay("code")} />}
            {step === "pair" && <PairPanel devices={pairing.nearby} target={pairing.target} asking={pairing.asking} onPick={pairing.setPicked} onAsk={(device) => void pairing.ask(device)} />}
            {friend && (
              <Panel title={friend.online ? t("和 {name} 配对好了", { name: friend.name }) : t("{name} 离线了", { name: friend.name })}>
                <button type="button" className="btn btn--primary lg" disabled={!friend.nearby} onClick={() => { if (friend.nearby) void pickForDraft(ctx, friend.nearby); }}>{t("选择文件…")}</button>
                <button type="button" className="btn lg" onClick={() => nav.go(`dev:${friend.id}`)}>{t("打开 {name}", { name: friend.name })}</button>
                <button type="button" className="btn btn--plain lg" onClick={() => pairing.setPicked(null)}>{t("再配一台")}</button>
              </Panel>
            )}
          </>
        )}
      </section>
    </div>
  );
}
