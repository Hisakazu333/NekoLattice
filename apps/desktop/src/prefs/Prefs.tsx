/* 设置：盖在主区上的一页，照原型 renderPrefs()。左边搜索 + 分类，右边标题 + 当前分类的内容。
   Esc 关闭由 App.tsx 处理；各分类的内容在同目录的 *Pane(s).tsx 里，全部接真实设置，没做的标「规划中」。 */
import { useRef, useState, type ReactNode } from "react";
import { useAppContext } from "../context/AppContext";
import { PANES, useNav, type PaneId } from "../shell/nav";
import { Ic, LogoMark } from "../ui/icons";
import type { IconName } from "../ui/icons";
import { GeneralPane, TransferPane } from "./GeneralPanes";
import { NetworkPane } from "./NetworkPane";
import { DevicesPane } from "./DevicesPane";
import { BridgePane, WorkspacePane } from "./SharePanes";
import { AdvancedPane, CapsPane, NotifyPane } from "./PlannedPanes";
import { PrivacyPane, StoragePane } from "./DataPanes";
import { AboutPane } from "./AboutPane";

const BODY: Record<PaneId, () => ReactNode> = {
  general: () => <GeneralPane />,
  transfer: () => <TransferPane />,
  network: () => <NetworkPane />,
  devices: () => <DevicesPane />,
  workspace: () => <WorkspacePane />,
  bridge: () => <BridgePane />,
  caps: () => <CapsPane />,
  notify: () => <NotifyPane />,
  privacy: () => <PrivacyPane />,
  storage: () => <StoragePane />,
  advanced: () => <AdvancedPane />,
  about: () => <AboutPane />
};

export function Prefs() {
  const { t } = useAppContext();
  const nav = useNav();
  const [query, setQuery] = useState("");
  const bodyRef = useRef<HTMLDivElement>(null);
  const q = query.trim().toLowerCase();
  const shown = PANES.filter(([, label]) => !q || t(label).toLowerCase().includes(q) || label.includes(q));
  const title = PANES.find(([key]) => key === nav.pane)?.[1] ?? "";

  const pick = (pane: PaneId) => {
    nav.setPane(pane);
    bodyRef.current?.scrollTo({ top: 0 });
  };

  return (
    <div className="prefs" id="prefs" role="region" aria-labelledby="prefsTitle">
      <aside className="prefs-side">
        <label className="prefs-find">
          <Ic name="search" size="sm" />
          <span className="sr">{t("搜索设置")}</span>
          <input id="prefsFind" placeholder={t("搜索设置")} value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
        <nav className="prefs-nav" aria-label={t("设置分类")}>
          {shown.length
            ? shown.map(([key, label, icon], index) => (
              <div key={key} style={{ display: "contents" }}>
                {(key === "about" || (index > 0 && (key === "workspace" || key === "notify"))) && <div className="pref-gap" />}
                <button type="button" className="pref-item" aria-current={nav.pane === key ? "page" : undefined} onClick={() => pick(key)}>
                  {icon === "logo" ? <LogoMark size={22} radius={6} /> : <span className="tile"><Ic name={icon as IconName} /></span>}
                  <span>{t(label)}</span>
                </button>
              </div>
            ))
            : <p className="pv-note" style={{ padding: 8 }}>{t("没有匹配的设置")}</p>}
        </nav>
      </aside>
      <section className="prefs-main">
        <header className="prefs-bar"><h1 id="prefsTitle">{t(title)}</h1></header>
        <div className="prefs-body" ref={bodyRef} key={nav.pane}>
          {BODY[nav.pane]()}
        </div>
      </section>
    </div>
  );
}
