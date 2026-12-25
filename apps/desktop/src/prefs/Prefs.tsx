/* 设置：盖在主区上的一页，照原型 renderPrefs()。左边搜索 + 分类，右边标题 + 当前分类的内容。
   Esc 关闭由 App.tsx 处理；各分类的内容在同目录的 *Pane(s).tsx 里，只放现在真能改的设置。
   搜索除了分类名，也按分类里各项设置的名字找（比如搜「端口」会找到「网络与连接」）。 */
import { useRef, useState, type ReactNode } from "react";
import { useAppContext } from "../context/AppContext";
import { PANES, useNav, type PaneId } from "../shell/nav";
import { Ic, LogoMark } from "../ui/icons";
import type { IconName } from "../ui/icons";
import { GeneralPane, TransferPane } from "./GeneralPanes";
import { NetworkPane } from "./NetworkPane";
import { DevicesPane } from "./DevicesPane";
import { WorkspacePane } from "./SharePanes";
import { PrivacyPane, StoragePane } from "./DataPanes";
import { AboutPane } from "./AboutPane";

const BODY: Record<PaneId, () => ReactNode> = {
  general: () => <GeneralPane />,
  transfer: () => <TransferPane />,
  network: () => <NetworkPane />,
  devices: () => <DevicesPane />,
  workspace: () => <WorkspacePane />,
  privacy: () => <PrivacyPane />,
  storage: () => <StoragePane />,
  about: () => <AboutPane />
};

/** 每个分类里的设置项名字（和面板里的行标题一致），搜索时一起匹配 */
const FIELDS: Record<PaneId, readonly string[]> = {
  general: ["外观", "动态效果", "语言", "名称"],
  transfer: ["保存位置", "按发送设备分子文件夹", "可信设备发来的东西", "收到文字时复制到剪贴板"],
  network: ["端口", "局域网收件码", "跨网收件", "跨网收件码", "发送限速", "连接诊断"],
  devices: ["可信设备", "配对新设备", "设备指纹"],
  workspace: ["远程工作区", "允许访问申请", "共享文件夹", "隔离终端", "设备权限", "访问记录"],
  privacy: ["传输记录", "清空记录", "保留多久", "中继只转发密文"],
  storage: ["收到的文件", "占用统计", "续传临时文件", "资料包导入区"],
  about: ["检查更新", "发布说明", "第三方许可"]
};

export function Prefs() {
  const { t } = useAppContext();
  const nav = useNav();
  const [query, setQuery] = useState("");
  const bodyRef = useRef<HTMLDivElement>(null);
  const q = query.trim().toLowerCase();
  const matches = (text: string) => t(text).toLowerCase().includes(q) || text.includes(q);
  const shown = PANES.filter(([key, label]) => !q || matches(label) || FIELDS[key].some(matches));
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
          <input
            id="prefsFind"
            placeholder={t("搜索设置")}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={event => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === "Enter" && shown[0]) pick(shown[0][0]);
              if (event.key === "Escape" && query) { event.stopPropagation(); setQuery(""); }
            }}
          />
        </label>
        <nav className="prefs-nav" aria-label={t("设置分类")}>
          {shown.length
            ? shown.map(([key, label, icon], index) => (
              <div key={key} style={{ display: "contents" }}>
                {index > 0 && (key === "workspace" || key === "privacy" || key === "about") && <div className="pref-gap" />}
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
