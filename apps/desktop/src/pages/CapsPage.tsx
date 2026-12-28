/* 算力与工具：还没有后端，整页如实写「规划中」。不列设备格子、不放「开放这台电脑」之类点了没用的按钮，
   只说清楚以后这里会做什么，再给一个现在能用的下一步。 */
import { useAppContext } from "../context/AppContext";
import { useNav } from "../shell/nav";
import { Empty, PlannedTag } from "../ui/lattice";

export function CapsPage() {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const paired = ctx.trustedDevices.length > 0;

  return (
    <div className="page">
      <Empty
        icon="chip"
        title={<>{t("算力与工具")}<PlannedTag /></>}
        sub={t("以后可以把几台配对设备的显卡和本机工具合起来用，比如几台电脑一起跑一个模型。现在还不能用，这一页不会调用任何设备。")}
        action={paired
          ? <button type="button" className="btn" onClick={() => nav.go("access")}>{t("看看 AI 与应用")}</button>
          : <button type="button" className="btn" onClick={() => nav.go("pair")}>{t("配对新设备")}</button>}
      />
    </div>
  );
}
