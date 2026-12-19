/* 侧栏「共享位置」：问一遍在线的可信设备有没有开放共享文件夹，开放了的才列出来。
   没开放、不在线或者出错都不列，进不去的位置不放进侧栏。 */
import { useEffect, useState } from "react";
import { invokeCommand, isTauriRuntime } from "../tauri";

export interface RemoteShare {
  deviceId: string;
  rootLabel: string;
}

interface RemoteWorkspaceInfo {
  root_label: string;
  current_path: string;
}

export function useRemoteShares(onlineIds: string[]): RemoteShare[] {
  const [shares, setShares] = useState<Record<string, string | null>>({});
  const key = [...onlineIds].sort().join(",");

  useEffect(() => {
    if (!isTauriRuntime() || !key) return;
    let active = true;
    const ids = key.split(",");
    void Promise.all(ids.map(async (deviceId) => {
      try {
        const info = await invokeCommand<RemoteWorkspaceInfo>("remote_access_get_workspace", { deviceId });
        return [deviceId, info.root_label || null] as const;
      } catch {
        return [deviceId, null] as const;
      }
    })).then((entries) => {
      if (active) setShares(Object.fromEntries(entries));
    });
    return () => { active = false; };
  }, [key]);

  return onlineIds.flatMap((deviceId) => {
    const rootLabel = shares[deviceId];
    return rootLabel ? [{ deviceId, rootLabel }] : [];
  });
}
