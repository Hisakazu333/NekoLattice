import { useAppContext } from "../../context/AppContext";
import { clockLeft } from "../../shell/timeLeft";
import { useDeadline } from "../../ui/useDeadline";
import { expiresAt } from "./grants";

/** App grants and workspace grants have different invalidation conditions. */
export function AppExpiry({ until, compact = false }: { until: number | null; compact?: boolean }) {
  const { t, locale } = useAppContext();
  const { now, expired } = useDeadline(until);
  if (!until) return compact ? t("不过期") : <>{t("不过期")} · {t("撤销后失效")}</>;
  if (expired) return <>{t("已过期")}</>;
  const left = until - now;
  const remaining = left < 86_400_000
    ? t("剩余 {time}", { time: clockLeft(until, now) })
    : t("剩余 {n} 天", { n: Math.ceil(left / 86_400_000) });
  if (compact) return remaining;
  return <time className="grant-time" dateTime={new Date(until).toISOString()}>
    {remaining} · {t("有效至 {time}", { time: expiresAt(until, locale) })}
  </time>;
}
