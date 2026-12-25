import { useEffect, useState } from "react";
import { useAppContext } from "../../context/AppContext";
import { ago, fmt } from "../../shell/model";
import type { TransferDto } from "../../types";
import { weeklyTransfers } from "./transferStats";

/** Update relative times even when the window stays open across a week boundary. */
export function WeeklyStats({ history }: { history?: TransferDto[] }) {
  const { transfers, trustedDevices, t } = useAppContext();
  const [, setTick] = useState(0);
  useEffect(() => {
    const refresh = () => setTick(value => value + 1);
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener("focus", refresh);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", refresh); };
  }, []);

  const week = weeklyTransfers(history ?? transfers);
  const items = history
    ? [[t("本周往来"), week.sent + week.received], [t("收发量"), fmt(week.bytes)],
       [t("上次往来"), week.lastMs ? ago(week.lastMs, t) : "—"]]
    : [[t("本周收到"), week.received], [t("本周发出"), week.sent], [t("可信设备"), trustedDevices.length]];
  return (
    <dl className="week-stats">
      {items.map(([label, value]) => (
        <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
      ))}
    </dl>
  );
}
