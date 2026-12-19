/* 设置 · 关于：照原型 PANE_BODY.about，另加「更新」一组。
   版本号读宿主（tauri.conf.json）；检查更新只读 GitHub Releases 上的最新版本号，有新版时给出下载页链接。
   应用里没有装打开外部链接的插件，所以这里的链接都是复制到剪贴板，用户自己在浏览器里打开。 */
import { useState } from "react";
import { useAppContext } from "../context/AppContext";
import { PROJECT_URL, autoUpdateCheckEnabled, setAutoUpdateCheck } from "../updateCheck";
import { Ic, LogoMark, Spinner } from "../ui/icons";
import { Group, Row, Switch } from "../ui/lattice";
import { OkRow, useCopy } from "./parts";

function UpdateGroup() {
  const ctx = useAppContext();
  const copy = useCopy();
  const { t } = ctx;
  const [auto, setAuto] = useState(autoUpdateCheckEnabled);
  const info = ctx.updateInfo;
  const state = ctx.updateState;
  const checking = state === "checking";

  const toggleAuto = (next: boolean) => {
    setAutoUpdateCheck(next);
    setAuto(next);
  };

  return (
    <Group title={t("更新")} foot={t("检查更新会访问 api.github.com，只读最新版本号，不上传任何数据；新版本需要自己下载安装。")}>
      {checking
        ? <div className="row"><div className="row-lead"><Spinner /><div className="row-main"><strong>{t("正在检查…")}</strong></div></div></div>
        : state === "latest"
          ? <OkRow title={t("已是最新版本")} sub={ctx.appVersion ? `v${ctx.appVersion}` : undefined} />
          : state === "available" && info
            ? (
              <Row title={t("{tag} 可以下载了", { tag: info.tagName })} sub={t("前往下载：复制链接后在浏览器里打开")}>
                <button type="button" className="btn btn--primary" onClick={() => copy(info.url, "已复制下载链接")}><Ic name="copy" size="sm" />{t("复制下载链接")}</button>
              </Row>
            )
            : (
              <Row title={state === "failed" ? t("检查失败") : t("检查更新")} sub={state === "failed" ? t("连不上 GitHub，稍后再试") : undefined}>
                <button type="button" className="btn" disabled={!ctx.appVersion} onClick={() => void ctx.checkUpdatesNow()}>{t("立即检查")}</button>
              </Row>
            )}
      {(state === "latest" || state === "available") && (
        <Row title={t("再检查一次")}>
          <button type="button" className="btn" disabled={checking} onClick={() => void ctx.checkUpdatesNow()}>{t("立即检查")}</button>
        </Row>
      )}
      <Row title={t("启动时自动检查")}>
        <Switch on={auto} label={t("启动时自动检查")} onChange={toggleAuto} />
      </Row>
    </Group>
  );
}

export function AboutPane() {
  const ctx = useAppContext();
  const copy = useCopy();
  const { t } = ctx;
  const version = ctx.appVersion;
  const notes = version ? `${PROJECT_URL}/releases/tag/v${version}` : `${PROJECT_URL}/releases`;

  return (
    <>
      <div className="about">
        <LogoMark size={96} />
        <div className="wordmark">Neko<b>Lattice</b></div>
        <p>{t("把你的设备连成一个整体")}</p>
        <p className="num" style={{ fontSize: 12 }}>{version ? t("版本 {v}", { v: version }) : t("版本未知（不在桌面端里运行）")}</p>
        <div className="confirm-actions" style={{ marginTop: 10 }}>
          <button type="button" className="btn" onClick={() => copy(notes, "已复制发布说明链接")}>{t("发布说明")}</button>
          <button type="button" className="btn" onClick={() => copy(PROJECT_URL, "已复制项目主页链接")}><Ic name="ext" size="sm" />{t("项目主页")}</button>
          <button type="button" className="btn" onClick={() => copy(`${PROJECT_URL}/blob/main/THIRD_PARTY_NOTICES.md`, "已复制第三方许可链接")}>{t("第三方许可")}</button>
        </div>
      </div>
      <UpdateGroup />
      <Group title={t("开源")}>
        <Row title={t("许可")}><span className="trail">Apache-2.0</span></Row>
        <Row title={t("参与贡献")}>
          <button type="button" className="btn btn--plain" onClick={() => copy(`${PROJECT_URL}/blob/main/CONTRIBUTING.md`, "已复制贡献指南链接")}>{t("贡献指南")}</button>
        </Row>
      </Group>
    </>
  );
}
