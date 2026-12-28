/* 远程工作区（ws:<设备 id>）：对方共享的文件夹和远程终端，照原型 wsPage()。
   先确认这台可信设备在线才去连；进来以后设备列表短暂掉线也不卸载，免得丢掉没保存的修改和终端。 */
import { useLayoutEffect, useState } from "react";
import { useAppContext } from "../context/AppContext";
import { useNav } from "../shell/nav";
import { buildDevices, type DeviceView } from "../shell/model";
import { WorkspaceView } from "./workspace/WorkspaceView";
import { WsUnavailable } from "./workspace/WsUnavailable";

export function WorkspacePage({ deviceId, rootLabel }: { deviceId: string; rootLabel: string }) {
  const { t, trustedDevices, nearbyDevices } = useAppContext();
  const { go } = useNav();
  const device = buildDevices(trustedDevices, nearbyDevices).find((item) => item.id === deviceId) ?? null;
  // This page is keyed by device ID. Keep the original identity and mounted editor
  // if the directory temporarily disappears or the same ID is paired with a new key.
  const [entered, setEntered] = useState<DeviceView | null>(device?.online ? device : null);
  useLayoutEffect(() => {
    if (!entered && device?.online) setEntered(device);
  }, [entered, device]);

  if (entered) {
    const samePeer = device?.trusted && device.trusted.public_key === entered.trusted?.public_key
      && device.trusted.paired_at_ms === entered.trusted?.paired_at_ms && device.fingerprint === entered.fingerprint;
    const peer = samePeer ? device : { ...entered, online: false, trusted: null, nearby: null };
    return <WorkspaceView device={peer} rootLabel={rootLabel} />;
  }

  const back = () => go(device ? `dev:${deviceId}` : "remote");
  if (!device) {
    return <WsUnavailable icon="device" title={t("找不到这台设备")} sub={t("它可能已经解除配对")} t={t} backLabel={t("远程工作区")} onBack={back} />;
  }
  return (
    <WsUnavailable
      icon="device"
      title={t("{name} 不在线", { name: device.name })}
      sub={t("它在局域网里上线后，才能打开共享文件夹")}
      t={t}
      onBack={back}
    />
  );
}
