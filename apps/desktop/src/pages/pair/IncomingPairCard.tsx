/* 别的设备发来的配对请求：两边核对同一串配对码，一致再接受。配对页和「等你决定」都用这张卡。 */
import { useAppContext } from "../../context/AppContext";
import { groupFingerprint, osLabel } from "../../shell/model";
import type { PendingPairingRequestDto } from "../../types";
import { Ic } from "../../ui/icons";
import { useJust } from "../../ui/lattice";
import { PixelCode } from "../../ui/PixelCode";

export function IncomingPairCard({ request }: { request: PendingPairingRequestDto }) {
  const ctx = useAppContext();
  const { t } = ctx;
  const j = useJust(request.request_id);
  const busy = ctx.busy === "pair";
  return (
    <div className={`card decide${j}`}>
      <div className="decide-h"><span className="dot dot--live" />{t("{name} 想和你配对", { name: request.device_name })}</div>
      <div className="decide-body">
        <div className="decide-title">{t("核对两边的配对码")}</div>
        <div className="decide-meta">
          <span>{osLabel(request.platform)}</span>
          <span>·</span>
          <span className="num">{request.host}</span>
          <span>·</span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
            <Ic name="lock" size="xs" />{t("指纹")} <span className="mono">{groupFingerprint(request.public_key_fingerprint)}</span>
          </span>
        </div>
        <div className="auth-code"><span>{t("对方屏幕上应该是")}</span><PixelCode value={request.pairing_code} /></div>
        <div className="actions">
          <button type="button" className="btn" disabled={busy} onClick={() => void ctx.respondPairingRequest(false)}>{t("拒绝")}</button>
          <button type="button" className="btn btn--primary" disabled={busy} onClick={() => void ctx.respondPairingRequest(true)}>{t("一致，接受")}</button>
        </div>
      </div>
    </div>
  );
}
