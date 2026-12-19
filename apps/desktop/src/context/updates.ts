/* 更新检查：启动时读宿主的真实版本；「启动时自动检查」打开时顺带查一次 GitHub Releases，
   设置「关于」里也可以手动查。只提示新版本和下载页，不下载、不安装。 */
import { useEffect, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { isTauriRuntime } from "../tauri";
import { autoUpdateCheckEnabled, checkForUpdate, type UpdateInfo } from "../updateCheck";

/** 当前版本以宿主（tauri.conf.json 的 version）为准，发版只改那三处版本号就会跟着变 */
async function currentVersion(): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  return getVersion();
}

export type UpdateState = "idle" | "checking" | "latest" | "available" | "failed";

export function useUpdateDomain(desktopRuntime: boolean) {
  const [appVersion, setAppVersion] = useState<string | null>(null);
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  const [updateState, setUpdateState] = useState<UpdateState>("idle");

  async function runCheck(version: string) {
    setUpdateState("checking");
    try {
      const info = await checkForUpdate(version);
      setUpdateInfo(info);
      setUpdateState(info ? "available" : "latest");
    } catch {
      setUpdateState("failed");
    }
  }

  useEffect(() => {
    if (!desktopRuntime) return;
    let active = true;
    currentVersion()
      .then((version) => {
        if (!active || !version) return;
        setAppVersion(version);
        if (autoUpdateCheckEnabled()) void runCheck(version);
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, [desktopRuntime]);

  async function checkUpdatesNow() {
    const version = appVersion ?? await currentVersion().catch(() => null);
    if (!version) return;
    setAppVersion(version);
    await runCheck(version);
  }

  return { appVersion, updateInfo, updateState, checkUpdatesNow };
}
