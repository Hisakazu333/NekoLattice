/* 原型 devicePage() 里的「X 开放给你」：只列真实的。共享文件夹按 remote_access_get_workspace 的回答；
   远程终端要先有共享文件夹，对方是否开放只有打开时才知道；算力与工具、屏幕操控没有后端，标「规划中」。 */
import { useAppContext } from "../../context/AppContext";
import type { DeviceView } from "../../shell/model";
import { useNav } from "../../shell/nav";
import { FolderTile, Pix } from "../../ui/icons";
import { PlannedTag, Tier } from "../../ui/lattice";
import type { ShareState } from "./hooks";

export function OpenToYouCard({ device, share }: { device: DeviceView; share: ShareState }) {
  const nav = useNav();
  const { t } = useAppContext();
  const offline = !device.online;
  const closedTag = <span className="tag">{offline ? t("离线") : share.phase === "loading" ? "…" : t("关闭")}</span>;
  const openWorkspace = () => nav.go(`ws:${device.id}`);

  return (
    <div className="card">
      <div className="card-h"><h2>{t("{name} 开放给你", { name: device.name })}</h2></div>
      {share.phase === "open" ? (
        <div className="offer-row">
          <FolderTile />
          <div>
            <strong>{t("共享文件夹「{name}」", { name: share.label })}<Tier k="write" /></strong>
            <span>{t("可以浏览、上传和修改里面的文件")}</span>
          </div>
          <button type="button" className="btn" disabled={offline} onClick={openWorkspace}>{t("打开")}</button>
        </div>
      ) : (
        <div className="offer-row">
          <span className="icon-tile"><Pix name="link" /></span>
          <div>
            <strong>{t("共享文件夹")}</strong>
            {share.phase === "loading" && <span>{t("正在询问对方…")}</span>}
          </div>
          {closedTag}
        </div>
      )}
      <div className="offer-row">
        <span className="icon-tile"><Pix name="terminal" /></span>
        <div>
          <strong>{t("远程终端")}<Tier k="high" /></strong>
          {share.phase === "open" && <span>{t("对方单独开放后，在共享文件夹里打开")}</span>}
        </div>
        {share.phase === "open"
          ? <button type="button" className="btn" disabled={offline} onClick={openWorkspace}>{t("打开")}</button>
          : closedTag}
      </div>
      <div className="offer-row">
        <span className="icon-tile"><Pix name="chip" /></span>
        <div><strong>{t("算力与工具")}<PlannedTag /></strong><span>{t("还没有接入")}</span></div>
        <button type="button" className="btn btn--plain" onClick={() => nav.go("caps")}>{t("查看")}</button>
      </div>
      <div className="offer-row">
        <span className="icon-tile"><Pix name="screen" /></span>
        <div><strong>{t("屏幕操控")}<PlannedTag /><Tier k="high" /></strong></div>
        <span className="tag">{t("关闭")}</span>
      </div>
    </div>
  );
}
