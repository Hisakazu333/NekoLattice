/* 原型 historyCard()：和这台设备最近的往来。每行可以右键，或点行尾的「更多」（菜单见 tasks/transferMenu）。 */
import { useAppContext } from "../../context/AppContext";
import { fmt, when, type DeviceView } from "../../shell/model";
import { useNav } from "../../shell/nav";
import type { TransferDto } from "../../types";
import { Ic, Thumb } from "../../ui/icons";
import { SecurityLabel, TransferState, useTransferMenu } from "../tasks/transferMenu";

const SHOWN = 6;

export function HistoryCard({ device, history }: { device: DeviceView; history: TransferDto[] }) {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const { rowProps, moreButton, menu } = useTransferMenu();

  return (
    <div className="card">
      <div className="card-h">
        <h2>{t("往来")}<span className="count">{history.length}</span></h2>
        <button type="button" className="btn btn--plain" onClick={() => nav.go("history")}>{t("全部")}</button>
      </div>
      {history.length === 0 && (
        <div className="resolved" style={{ padding: "6px 0 4px" }}>
          <Ic name="clock" size="sm" />{t("还没有和 {name} 互发过", { name: device.name })}
        </div>
      )}
      {history.slice(0, SHOWN).map((transfer) => {
        const out = transfer.direction === "send";
        const name = transfer.root_name || t("未命名传输");
        const meta = transfer.file_count > 1
          ? `${fmt(transfer.total_bytes)} · ${t("{n} 项", { n: transfer.file_count })}`
          : fmt(transfer.total_bytes);
        return (
          <div className="list-row" key={transfer.id} {...rowProps(transfer)}>
            <Thumb name={name} size="sm" group={transfer.file_count > 1} />
            <div style={{ minWidth: 0 }}>
              <span className="t">{name}</span>
              <span className="m">
                <span className="dir"><Ic name={out ? "up" : "down"} /></span>
                <span className="log-meta">{t(out ? "发给 {name}" : "来自 {name}", { name: device.name })} · {meta}</span>
                <SecurityLabel transfer={transfer} />
              </span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <div className="end"><span>{when(transfer.created_at_ms, t)}</span><TransferState transfer={transfer} /></div>
              {moreButton(transfer)}
            </div>
          </div>
        );
      })}
      {menu}
    </div>
  );
}
