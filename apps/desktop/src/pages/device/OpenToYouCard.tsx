/* 「X 开放给你」：只问真实的。在线时用 remote_access_get_workspace 问对方开放了哪个共享文件夹；
   只显示对方实际给这台设备的权限，离线时不问。 */
import { useAppContext } from "../../context/AppContext";
import type { DeviceView } from "../../shell/model";
import { useNav } from "../../shell/nav";
import { FolderTile, Ic } from "../../ui/icons";
import { RequestAccess } from "../workspace/RequestAccess";
import { levelLabel } from "../../shell/workspaceAccess";
import { useJust } from "../../ui/lattice";
import type { ShareState } from "../../shell/shareProbe";

export function OpenToYouCard({ device, share }: { device: DeviceView; share: ShareState }) {
  const nav = useNav();
  const { t } = useAppContext();
  const offline = !device.online;
  const j = useJust(offline ? "off" : share.phase);

  return (
    <div className={`card${j}`}>
      <div className="card-h"><h2>{t("{name} 开放给你的", { name: device.name })}</h2></div>
      {share.phase === "open" ? (
        <div className="offer-row">
          <FolderTile />
          <div>
            <strong>{t("共享文件夹「{name}」", { name: share.label })}</strong>
            <span>{share.level && t(levelLabel[share.level])}</span>
          </div>
          <button type="button" className="btn" disabled={offline} onClick={() => nav.go(`ws:${device.id}`)}>{t("打开")}</button>
        </div>
      ) : share.phase === "locked" ? (
        <div className="offer-row"><FolderTile /><div>{t(share.pending ? "等待对方确认" : "未授权")}</div><RequestAccess device={device} share={share} /></div>
      ) : (
        <div className="resolved" style={{ padding: "6px 0 4px" }}>
          <Ic name={share.phase === "loading" ? "clock" : "folderOpen"} size="sm" />
          {offline
            ? t("{name} 离线，上线后才知道它开放了什么", { name: device.name })
            : share.phase === "loading"
              ? t("正在问 {name}…", { name: device.name })
              : share.gap === "folder"
                ? t("{name} 没有共享文件夹给你。请对方选择文件夹并授权。", { name: device.name })
                : share.gap === "off" ? t("还没打开共享")
                  : share.gap === "unreachable" ? t("还没打开共享，或者被防火墙挡住了") : t(share.reason)}
        </div>
      )}
    </div>
  );
}
