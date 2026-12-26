import { parseReceivePortValue, parseSendLimit } from "./networkInput";
import { useState } from "react";
import { invokeCommand } from "../tauri";
import { errorMessage, normalizeReceivePolicy, type BusyMode, type ReceivePolicyMode } from "./helpers";
import type { Translate } from "../i18n";
import type { AppSnapshot } from "../types";

interface SettingsDeps {
  setBusy: (mode: BusyMode | null) => void;
  setError: (message: string | null) => void;
  setToast: (message: string | null) => void;
  /** 收件开着时让保存位置 / 端口 / 跨网模式马上生效（静默重开收件） */
  reopenReceive: (next?: { receiveDir?: string; receivePort?: number }) => Promise<void>;
  /** 正在收东西：这时不改收件设置，避免打断 */
  receiveInFlight: () => boolean;
  t: Translate;
}

export function useSettingsDomain(deps: SettingsDeps) {
  const { setBusy, setError, setToast, reopenReceive, receiveInFlight, t } = deps;
  const [deviceNameInput, setDeviceNameInput] = useState("这台电脑");

  const [receivePolicy, setReceivePolicy] = useState<ReceivePolicyMode>("always_ask");

  const [bindPort, setBindPort] = useState("45821");

  const [sendLimitInput, setSendLimitInput] = useState("0");

  const [receiveDir, setReceiveDir] = useState("~/NekoLattice");

  const [snapshot, setSnapshot] = useState<AppSnapshot | null>(null);

  async function refreshSnapshot() {
    const nextSnapshot = await invokeCommand<AppSnapshot>("get_app_snapshot");
    setSnapshot(nextSnapshot);
    setDeviceNameInput(nextSnapshot.device_name);
    setReceiveDir(nextSnapshot.receive_dir);
    setBindPort(String(nextSnapshot.receive_port));
    setSendLimitInput(String(nextSnapshot.send_limit_kbps ?? 0));
    setReceivePolicy(normalizeReceivePolicy(nextSnapshot.receive_policy));
  }

  async function chooseReceiveDir() {
    if (receiveInFlight()) return;
    setBusy("pick-receive");
    setError(null);
    try {
      const pickedDir = await invokeCommand<string | null>("select_receive_dir", { title: t("选择收到的文件存到哪里") });
      if (pickedDir) {
        await invokeCommand<void>("set_receive_dir", { receiveDir: pickedDir });
        setReceiveDir(pickedDir);
        await refreshSnapshot();
        await reopenReceive({ receiveDir: pickedDir });
        setToast("保存位置已更新");
      }
    } catch (nextError) {
      setError(errorMessage(nextError));
    } finally {
      setBusy(null);
    }
  }

  /** 改回 NekoLattice 自己的收件文件夹（不存在会建好） */
  async function resetReceiveDir() {
    if (receiveInFlight() || snapshot?.receive_dir_is_default) return;
    setBusy("pick-receive");
    setError(null);
    try {
      const dir = await invokeCommand<string>("use_default_receive_dir");
      setReceiveDir(dir);
      await refreshSnapshot();
      await reopenReceive({ receiveDir: dir });
      setToast("保存位置已更新");
    } catch (nextError) {
      setError(errorMessage(nextError));
    } finally {
      setBusy(null);
    }
  }

  /** 引导的第一步：把收件文件夹真的建出来。已经有了就不动 */
  async function createReceiveDir() {
    if (!snapshot || snapshot.receive_dir_ready) return;
    setBusy("pick-receive");
    setError(null);
    try {
      if (snapshot.receive_dir_is_default) await invokeCommand<string>("use_default_receive_dir");
      else await invokeCommand<void>("set_receive_dir", { receiveDir: snapshot.receive_dir });
      await refreshSnapshot();
    } catch (nextError) {
      setError(errorMessage(nextError));
    } finally {
      setBusy(null);
    }
  }

  /** 收件一打开，宿主就把文件夹建好了：不用再问一遍 */
  function markReceiveDirReady() {
    setSnapshot((current) => (current && !current.receive_dir_ready ? { ...current, receive_dir_ready: true } : current));
  }

  async function saveReceivePort() {
    const nextReceivePort = parseReceivePortValue(bindPort);
    if (nextReceivePort === null) {
      setError("端口必须是 1-65535");
      setBindPort(String(snapshot?.receive_port ?? ""));
      return;
    }
    if (nextReceivePort === snapshot?.receive_port || receiveInFlight()) {
      setBindPort(String(snapshot?.receive_port ?? nextReceivePort));
      return;
    }
    setBusy("pick-receive");
    setError(null);
    try {
      await invokeCommand<void>("set_receive_port", { receivePort: nextReceivePort }).catch(error => {
        setBindPort(String(snapshot?.receive_port ?? ""));
        throw error;
      });
      setBindPort(String(nextReceivePort));
      setSnapshot((current) => (current ? { ...current, receive_port: nextReceivePort } : current));
      await reopenReceive({ receivePort: nextReceivePort });
      setToast("端口已更新");
    } catch (nextError) {
      setError(errorMessage(nextError));
    } finally {
      setBusy(null);
    }
  }

  async function saveSendLimit(overrideKbps?: number) {
    const nextLimit = parseSendLimit(overrideKbps == null ? sendLimitInput : String(overrideKbps));
    if (nextLimit === null) {
      setError("限速需为 0-1000000 KB/s（0 = 不限）");
      return false;
    }
    if (nextLimit === snapshot?.send_limit_kbps) {
      setSendLimitInput(String(nextLimit));
      return true;
    }
    setBusy("pick-receive");
    setError(null);
    try {
      await invokeCommand<void>("set_send_limit", { sendLimitKbps: nextLimit });
      setSendLimitInput(String(nextLimit));
      setSnapshot((current) => (current ? { ...current, send_limit_kbps: nextLimit } : current));
      setToast(nextLimit === 0 ? "已解除发送限速" : "发送限速已更新");
      return true;
    } catch (nextError) {
      setError(errorMessage(nextError));
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function updateIrohReceiveMode(mode: "off" | "direct" | "relay") {
    if (receiveInFlight()) return;
    setBusy("receive-policy");
    setError(null);
    try {
      await invokeCommand<void>("set_iroh_receive_mode", { mode });
      setSnapshot((current) => (current ? { ...current, iroh_receive_mode: mode } : current));
      // 跨网收件端点随收件一起启动，收件开着时重开一次才会按新模式监听
      await reopenReceive();
      setToast(
        mode === "off"
          ? "跨网收件已关闭"
          : mode === "direct"
            ? "收件端已切换为直连"
            : "跨网收件：中继模式（经 n0 公共中继，仅密文）"
      );
    } catch (nextError) {
      setError(errorMessage(nextError));
    } finally {
      setBusy(null);
    }
  }

  async function updateOrganizeByDevice(enabled: boolean) {
    setBusy("receive-policy");
    setError(null);
    try {
      await invokeCommand<void>("set_organize_receive_by_device", { enabled });
      setSnapshot((current) =>
        current ? { ...current, organize_receive_by_device: enabled } : current
      );
      setToast(enabled ? "收到的文件会按设备分文件夹" : "收到的文件不再按设备分文件夹");
    } catch (nextError) {
      setError(errorMessage(nextError));
    } finally {
      setBusy(null);
    }
  }

  /** 让附近的设备发现这台电脑：关掉后发现服务停止广播，宿主两秒内生效 */
  async function updateDiscoveryEnabled(enabled: boolean) {
    setBusy("receive-policy");
    setError(null);
    try {
      await invokeCommand<void>("set_discovery_enabled", { enabled });
      setSnapshot((current) => (current ? { ...current, discovery_enabled: enabled } : current));
      setToast(enabled ? "附近的设备能发现这台电脑了" : "附近的设备不会再发现这台电脑");
    } catch (nextError) {
      setError(errorMessage(nextError));
    } finally {
      setBusy(null);
    }
  }

  async function updateReceivePolicy(nextPolicy: ReceivePolicyMode) {
    if (nextPolicy === receivePolicy) return;
    setBusy("receive-policy");
    setError(null);
    try {
      await invokeCommand<void>("set_receive_policy", { receivePolicy: nextPolicy });
      setReceivePolicy(nextPolicy);
      setSnapshot((current) => (current ? { ...current, receive_policy: nextPolicy } : current));
      const policyToasts = { block_all: "已拒收所有来件", always_ask: "来件每次先问你", auto_accept_trusted: "可信设备发来的直接收下" };
      setToast(policyToasts[nextPolicy]);
    } catch (nextError) {
      setError(errorMessage(nextError));
    } finally {
      setBusy(null);
    }
  }

  async function saveDeviceName() {
    const nextName = deviceNameInput.trim();
    if (!nextName || nextName === snapshot?.device_name) return;
    setBusy("device-name");
    setError(null);
    try {
      const savedName = await invokeCommand<string>("set_device_name", { deviceName: nextName });
      setSnapshot((current) =>
        current
          ? {
              ...current,
              device_name: savedName,
              device_identity: { ...current.device_identity, device_name: savedName }
            }
          : current
      );
      setDeviceNameInput(savedName);
      setToast("设备名已保存");
    } catch (nextError) {
      setError(errorMessage(nextError));
    } finally {
      setBusy(null);
    }
  }

  async function openPath(path: string) {
    setBusy("open");
    setError(null);
    try {
      await invokeCommand<void>("open_path", { path });
    } catch (nextError) {
      setError(errorMessage(nextError));
    } finally {
      setBusy(null);
    }
  }
  return {
    snapshot, receiveDir, bindPort, receivePolicy, deviceNameInput,
    setReceiveDir, setBindPort, setReceivePolicy, setDeviceNameInput,
    refreshSnapshot, chooseReceiveDir, resetReceiveDir, createReceiveDir, markReceiveDirReady, saveReceivePort, sendLimitInput, setSendLimitInput, saveSendLimit, updateOrganizeByDevice, updateDiscoveryEnabled, updateIrohReceiveMode,
    updateReceivePolicy, saveDeviceName, openPath,
  };
}

