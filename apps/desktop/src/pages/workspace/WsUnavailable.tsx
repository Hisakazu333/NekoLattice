/* 打不开共享文件夹时的空状态：照原型 emptyBlock()，写清原因，给一个回设备页的按钮。 */
import type { CSSProperties } from "react";
import { Empty } from "../../ui/lattice";
import type { Translate } from "./types";

/** 工作区是贴边的 .content.is-flush，空状态要自己补回普通页面的留白 */
const PAD: CSSProperties = { width: "100%", padding: "28px 32px 40px" };

export function WsUnavailable({ icon, title, sub, t, onBack, onRetry, backLabel }: {
  icon: string;
  title: string;
  sub: string;
  t: Translate;
  onBack: () => void;
  onRetry?: () => void;
  backLabel?: string;
}) {
  return (
    <div className="page narrow" style={PAD}>
      <Empty
        icon={icon}
        title={title}
        sub={sub}
        action={(
          <div className="confirm-actions">
            {onRetry && <button type="button" className="btn" onClick={onRetry}>{t("重试")}</button>}
            <button type="button" className="btn btn--primary" onClick={onBack}>{backLabel ?? t("回到设备页")}</button>
          </div>
        )}
      />
    </div>
  );
}
