/* 别的设备发来的配对请求：两边核对同一串配对码，一致再接受。配对页和「等你决定」都用这张卡。 */
import { useAppContext } from "../../context/AppContext";
import { osLabel } from "../../shell/model";
import type { PendingPairingRequestDto } from "../../types";
import { Fingerprint } from "../../ui/Fingerprint";
import { useJust } from "../../ui/lattice";
import { DecisionRow } from "../tasks/DecisionRow";
import { PixelCode } from "../../ui/PixelCode";

export function IncomingPairCard({ request, inList = false }: { request: PendingPairingRequestDto; inList?: boolean }) {
  const ctx = useAppContext();
  const { t } = ctx;
  const j = useJust(request.request_id);
  const busy = ctx.busy === "pair";
  const title = t("{name} 想和你配对", { name: request.device_name });
  const reject = <button type="button" className="btn" disabled={busy}
    onClick={() => void ctx.respondPairingRequest(false)}>{t("拒绝")}</button>;
  const origin = <>{osLabel(request.platform)} · <bdi className="num">{request.host}</bdi></>;
  const check = (
    <>
      <div className="decide-title">{t("核对两边的配对码")}</div>
      <div className="decide-meta">
        {!inList && origin}
        <Fingerprint value={request.public_key_fingerprint} compact />
      </div>
      <div className="auth-code"><span>{t("对方屏幕上应该是")}</span><PixelCode value={request.pairing_code} /></div>
      <div className="actions">
        {reject}
        <button type="button" className="btn btn--primary" disabled={busy}
          onClick={() => void ctx.respondPairingRequest(true)}>{t("一致，接受")}</button>
      </div>
    </>
  );
  if (inList) {
    return <DecisionRow icon="link" title={title} meta={origin} actions={reject} review>{check}</DecisionRow>;
  }
  return (
    <div className={`card decide${j}`}>
      <div className="decide-h"><span className="dot dot--live" />{title}</div>
      <div className="decide-body">{check}</div>
    </div>
  );
}
