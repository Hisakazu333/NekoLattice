/** Provider assembly (1,000-line tier). Domain hooks manage sending, preferences and bridge operations. */
import {
  EMPTY_TRANSFER_METRICS, TransferMetrics, BusyMode, ComposerMode, AppearanceMode,
  ReceivePolicyMode, errorMessage, normalizeReceivePolicy, readInitialAppearance,
  portFromBindAddr, buildPathPayload, uniquePaths, keepIfEqual, resetTransferMetrics, APPEARANCE_STORAGE_KEY,
  lastPathSegment, copyTextToClipboard,
  readTextSnippetAutoCopy, writeTextSnippetAutoCopy,
  deviceIdAtDropPosition, dropBlocked, isTransferActivePhase
} from "./helpers";
import { parseReceivePortValue } from "./networkInput";
import { createSnippetObserver } from "./receivedText";
import { useSettingsDomain } from "./settings";
import { useComposerDomain } from "./composer";
import { useSendDomain } from "./send";
import type { AppContextType } from "./appContextTypes";
import { useInboxDomain } from "./inbox";
import { useBridgeDomain } from "./bridge";
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { readInitialLocale, translate, writeLocale, type Locale } from "../i18n";
import { listen } from "@tauri-apps/api/event";
import { bindWindowDragDrop } from "../dragDrop";
import { useUpdateDomain } from "./updates";
import { invokeCommand, isTauriRuntime } from "../tauri";
import {
  bundleImportStrategyLabel,
  markBundleDeleted,
  markBundleImportFailed
} from "../bundleState";
import { localBridgeStatusLabel } from "../localBridgeState";
import {
  shouldRunDiagnosticsRefresh,
  REALTIME_REFRESH_INTERVAL_MS,
  shouldRefreshDirectoryOnModeActivation,
  shouldRefreshDirectoryForMode,
  shouldRunDirectoryRefresh,
  STARTUP_SLOW_REFRESH_DELAY_MS
} from "../refreshSchedule";
import { shouldShowActiveTransferBar } from "../transferProgress";
import type {
  AppSnapshot,
  DesktopRealtimeSnapshotDto,
  DeviceDto,
  DiscoveryStatusDto,
  LocalBridgeAuthorizationDto,
  LocalBridgePendingActionDto,
  LocalBridgePendingActionResultDto,
  LocalBridgeRuntimeStatusDto,
  ManualBundleCreateDto,
  PendingPairingRequestDto,
  PendingReceiveOfferDto,
  ReceivePortDiagnosticsDto,
  ReceivedBundleDto,
  ReceiveReportDto,
  ReceiveSessionDto,
  SendReportDto,
  TrustedDeviceDto,
  TransferDto,
  TransferPlanDto,
  TransferScanProgressDto,
  TransferStatusDto,
  LocalBridgeAuthorizationListDto,
  LocalBridgePendingActionListDto,
  LocalBridgePendingActionResultListDto,
  LocalBridgeResponseDto
} from "../types";

// ---------------------------------------------------------
// 声明和工具函数 / Helper Declarations and Utility Functions
// ---------------------------------------------------------

function isTrustedDeviceState(state: string): boolean {
  return state === "Trusted";
}

function trustedDeviceToDeviceDto(device: TrustedDeviceDto): DeviceDto {
  return {
    id: device.device_id,
    name: device.device_name,
    platform: device.platform,
    trust_state: "Trusted",
    pairing_code: device.pairing_code,
    host: device.host,
    port: device.port,
    public_key_fingerprint: device.public_key_fingerprint
  };
}

// ---------------------------------------------------------
// Context 接口定义 / Context Interface Definition
// ---------------------------------------------------------

const AppContext = createContext<AppContextType | undefined>(undefined);

// ---------------------------------------------------------
// Context 提供者实现 / Context Provider Implementation
// ---------------------------------------------------------

export function AppProvider({ children }: { children: ReactNode }) {
  const [connectionCode, setConnectionCode] = useState("");
  const [sendReport, setSendReport] = useState<SendReportDto | null>(null);
  const [nearbyDevices, setNearbyDevices] = useState<DeviceDto[]>([]);
  const [discoveryStatus, setDiscoveryStatus] = useState<DiscoveryStatusDto | null>(null);
  const [receiveSession, setReceiveSession] = useState<ReceiveSessionDto | null>(null);
  const [receiveDiagnostics, setReceiveDiagnostics] = useState<ReceivePortDiagnosticsDto | null>(null);
  const [receiveStatus, setReceiveStatus] = useState<string | null>(null);
  const [receiveReport, setReceiveReport] = useState<ReceiveReportDto | null>(null);
  const promptRevision = useRef(0);
  const responding = useRef(new Set<number>());
  const [acceptedOffer, setAcceptedOffer] = useState<PendingReceiveOfferDto | null>(null);
  const [pairingTarget, setPairingTarget] = useState<DeviceDto | null>(null);
  const [pendingReceiveOffer, setPendingReceiveOffer] = useState<PendingReceiveOfferDto | null>(null);
  const [pendingPairingRequest, setPendingPairingRequest] = useState<PendingPairingRequestDto | null>(null);
  const [transferStatus, setTransferStatus] = useState<TransferStatusDto | null>(null);
  const [sendTransferStatus, setSendTransferStatus] = useState<TransferStatusDto | null>(null);
  const [receiveTransferStatus, setReceiveTransferStatus] = useState<TransferStatusDto | null>(null);
  const [history, setTransfers] = useState<TransferDto[] | null>(null);
  const transfers = history ?? [];
  const [reportsReady, setReportsReady] = useState(false);
  const lastCompletedReceive = useRef<string | null | undefined>(undefined);
  const [trustedDevices, setTrustedDevices] = useState<TrustedDeviceDto[]>([]);
  const [directoryReady, setDirectoryReady] = useState(false);
  const [selectedTransferId, setSelectedTransferId] = useState<string | null>(null);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [selectedDeviceSnapshot, setSelectedDeviceSnapshot] = useState<DeviceDto | null>(null);
  const [connectionCodeOpen, setConnectionCodeOpen] = useState(false);
  const [mode, setMode] = useState<ComposerMode>("send");
  const [appearance, setAppearance] = useState<AppearanceMode>(() => readInitialAppearance());
  const [locale, setLocale] = useState<Locale>(() => readInitialLocale());
  const t = useCallback(
    (text: string, vars?: Record<string, string | number>) => translate(locale, text, vars),
    [locale]
  );
  const [autoCopyTextSnippets, setAutoCopyTextSnippetsState] = useState(() =>
    readTextSnippetAutoCopy()
  );
  const [snippetObserver] = useState(createSnippetObserver);

  const [dragActive, setDragActive] = useState(false);
  const [dragDropReady, setDragDropReady] = useState(false);
  const [busy, setBusy] = useState<BusyMode | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [transferMetrics, setTransferMetrics] = useState<TransferMetrics>(EMPTY_TRANSFER_METRICS);
  const sendStartedAt = useRef(0);

  const desktopRuntime = useMemo(() => isTauriRuntime(), []);
  const previousTransferStatus = useRef<TransferStatusDto | null>(null);
  const autoReceiveStarted = useRef(false);
  const realtimeRefreshInFlight = useRef(false);
  const directoryRefreshInFlight = useRef(false);
  const transfersRefreshSeq = useRef(0);
  const diagnosticsRefreshInFlight = useRef(false);
  const lastDirectoryRefreshAt = useRef(0);
  const lastDiagnosticsRefreshAt = useRef(0);
  const previousMode = useRef<ComposerMode | null>(null);

const {
    snapshot, receiveDir, bindPort, receivePolicy, deviceNameInput,
    sendLimitInput, setSendLimitInput, saveSendLimit, updateOrganizeByDevice, updateDiscoveryEnabled, updateIrohReceiveMode,
    setReceiveDir, setBindPort, setReceivePolicy, setDeviceNameInput,
    refreshSnapshot, chooseReceiveDir, resetReceiveDir, saveReceivePort,
    updateReceivePolicy, saveDeviceName, openPath,
  } = useSettingsDomain({
    setBusy, setError, setToast, reopenReceive, receiveInFlight, t
  });

  const {
    selectedPaths, setSelectedPaths, manualPaths, setManualPaths,
    manualBundleType, setManualBundleType, manualBundleDisplayName, setManualBundleDisplayName,
    manualBundleSourceApp, setManualBundleSourceApp, manualBundleSourcePath, setManualBundleSourcePath,
    plan, setPlan, scanStatus, setScanStatus,
    createdManualBundle, setCreatedManualBundle,
    pickFiles, pickFolders, chooseManualBundleSourceDir, createManualBundleForSend,
    applyPickedPaths, removePath, clearQueue, scanPaths,
  } = useComposerDomain({ setBusy, setError, setToast, setSendReport, t });

  const {
    stagedBundles, setStagedBundles,
    importCurrentStagedBundle, rollbackCurrentBundle, deleteCurrentStagedBundle,
  } = useInboxDomain({ setBusy, setError, setToast, setReceiveReport, refreshDirectoryState, refreshReceiveState, t });

  const {
    localBridgeStatus, setLocalBridgeStatus,
    localBridgeAuthorizations, setLocalBridgeAuthorizations,
    localBridgePendingActions, setLocalBridgePendingActions,
    localBridgeActionResults, setLocalBridgeActionResults,
    localBridgeCheck, setLocalBridgeCheck,
    refreshLocalBridgeStatus, refreshLocalBridgeAuthorizations,
    refreshLocalBridgePendingActions, refreshLocalBridgeActionResults,
    runLocalBridgeSelfCheck, confirmLocalBridgeAuthorization,
    removeLocalBridgePendingAction, respondLocalBridgePendingAction,
    revokeLocalBridgeAuthorization, pruneLocalBridgeAuthorizations,
  } = useBridgeDomain({ setBusy, setError, setToast, refreshDirectoryState, t });

  const transferPaths = useMemo(
    () => buildPathPayload(selectedPaths, manualPaths),
    [manualPaths, selectedPaths]
  );

  const trustedNearbyDevices = useMemo(
    () => nearbyDevices.filter((device) => device.trust_state === "Trusted"),
    [nearbyDevices]
  );

  const selectedDevice = useMemo(
    () =>
      trustedNearbyDevices.find((device) => device.id === selectedDeviceId) ??
      (selectedDeviceSnapshot?.id === selectedDeviceId ? selectedDeviceSnapshot : null) ??
      null,
    [selectedDeviceId, selectedDeviceSnapshot, trustedNearbyDevices]
  );

  const trimmedConnectionCode = connectionCode.trim();

  const {
    sendQueue, sendInFlightRef, sendTargetId, canPauseSend, resendTransfer, sendCurrentTransfer, sendFilesToDevice, sendDroppedPathsTo, sendPathsToCode,
    pauseCurrentTransfer, resumeQueuedSendById, cancelQueuedSend, clearSendQueue
  } = useSendDomain({
    busy, transferPaths, selectedDevice,
    connectionCode: connectionCodeOpen ? trimmedConnectionCode : "",
    setSelectedDeviceId, setConnectionCodeOpen, setConnectionCode,
    setBusy, setError, setToast, setSendReport, refreshTransfers, t,
    onSendStart: () => {
      sendStartedAt.current = Date.now();
      setSendTransferStatus(null);
    },
    cancelSend: () => cancelCurrentTransfer("send")
  });

  // Native snapshots, events and polling.

  useEffect(() => {
    document.documentElement.dataset.theme = appearance;
    document.documentElement.classList.toggle("dark", appearance === "dark");
    try { window.localStorage.setItem(APPEARANCE_STORAGE_KEY, appearance); } catch { /* memory only */ }
  }, [appearance]);

  useEffect(() => {
    writeLocale(locale);
  }, [locale]);

  useEffect(() => {
    if (!desktopRuntime) return;
    refreshSnapshot().catch((nextError) => setError(errorMessage(nextError)));
    refreshLocalBridgeStatus().catch(() => undefined);
    refreshLocalBridgeAuthorizations().catch(() => undefined);
    refreshLocalBridgePendingActions().catch(() => undefined);
    refreshLocalBridgeActionResults().catch(() => undefined);
    const slowRefreshTimer = window.setTimeout(() => {
      refreshReceiveState({ includeDiagnostics: true, includeDirectoryState: true }).catch(() => undefined);
    }, STARTUP_SLOW_REFRESH_DELAY_MS);
    return () => window.clearTimeout(slowRefreshTimer);
  }, []);

  // 更新检查：读宿主真实版本，按设置决定启动时是否自动查（见 context/updates.ts）
  const { appVersion, updateInfo, updateState, checkUpdatesNow } = useUpdateDomain(desktopRuntime);

  const hasActiveTransfer = Boolean(transferStatus && shouldShowActiveTransferBar(transferStatus));

  useEffect(() => {
    if (!snapshot || receiveSession || autoReceiveStarted.current) return;
    autoReceiveStarted.current = true;
    startReceive({
      receiveDirOverride: snapshot.receive_dir,
      receivePortOverride: snapshot.receive_port,
      silent: true
    }).catch((nextError) => setError(errorMessage(nextError)));
  }, [snapshot, receiveSession]);

  useEffect(() => {
    if (!desktopRuntime) return;
    const timer = window.setInterval(() => {
      const shouldRefreshDirectory =
        shouldRefreshDirectoryForMode(mode, hasActiveTransfer) &&
        shouldRunDirectoryRefresh(Date.now(), lastDirectoryRefreshAt.current);
      refreshReceiveState({
        includeDiagnostics: shouldRunDiagnosticsRefresh(Date.now(), lastDiagnosticsRefreshAt.current),
        includeDirectoryState: shouldRefreshDirectory
      }).catch(() => undefined);
      // 侧栏一直显示「等你决定」的数量和「AI 与应用」的授权数，本机接入的状态每轮都要刷新
      refreshLocalBridgeStatus().catch(() => undefined);
      refreshLocalBridgePendingActions().catch(() => undefined);
      if (mode === "settings" || mode === "transfers" || shouldRefreshDirectory) {
        refreshLocalBridgeAuthorizations().catch(() => undefined);
        refreshLocalBridgeActionResults().catch(() => undefined);
      }
    }, REALTIME_REFRESH_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [desktopRuntime, hasActiveTransfer, mode]);

  useEffect(() => {
    const lastMode = previousMode.current;
    previousMode.current = mode;
    if (!shouldRefreshDirectoryOnModeActivation(mode, lastMode, hasActiveTransfer)) return;
    refreshDirectoryState().catch(() => undefined);
  }, [desktopRuntime, hasActiveTransfer, mode]);

  useEffect(() => {
    if (!desktopRuntime) return;
    let active = true;
    const unlistenPromise = listen<TransferScanProgressDto>("transfer_scan_progress", (event) => {
      if (!active) return;
      setScanStatus(event.payload);
    });

    return () => {
      active = false;
      unlistenPromise.then((unlisten) => unlisten()).catch(() => undefined);
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (!selectedDeviceId) return;
    const latestDevice = nearbyDevices.find((device) => device.id === selectedDeviceId);
    if (!latestDevice || latestDevice.trust_state !== "Trusted") {
      // The device went offline or lost trust: drop the stale snapshot so the
      // composer stops offering it as a valid send target.
      setSelectedDeviceSnapshot(null);
      return;
    }
    setSelectedDeviceSnapshot(latestDevice);
  }, [nearbyDevices, selectedDeviceId]);

  useEffect(() => {
    if (mode !== "send") return;
    if (selectedDeviceId || connectionCodeOpen || trimmedConnectionCode.length > 0) return;
    if (trustedNearbyDevices.length !== 1) return;
    setSelectedDeviceId(trustedNearbyDevices[0].id);
    setSelectedDeviceSnapshot(trustedNearbyDevices[0]);
  }, [connectionCodeOpen, mode, selectedDeviceId, trimmedConnectionCode.length, trustedNearbyDevices]);

  useEffect(() => {
    if (!transferStatus || transferStatus.phase !== "transferring") {
      previousTransferStatus.current = transferStatus;
      setTransferMetrics((current) => resetTransferMetrics(current));
      return;
    }

    const previous = previousTransferStatus.current;
    previousTransferStatus.current = transferStatus;

    if (
      !previous ||
      previous.direction !== transferStatus.direction ||
      previous.updated_at_ms >= transferStatus.updated_at_ms ||
      transferStatus.bytes_transferred < previous.bytes_transferred
    ) {
      return;
    }

    const elapsedSeconds = (transferStatus.updated_at_ms - previous.updated_at_ms) / 1000;
    if (elapsedSeconds <= 0) return;

    const speedBytesPerSecond =
      (transferStatus.bytes_transferred - previous.bytes_transferred) / elapsedSeconds;
    const remainingBytes = Math.max(0, transferStatus.total_bytes - transferStatus.bytes_transferred);
    setTransferMetrics((current) =>
      keepIfEqual(current, {
        speedBytesPerSecond,
        etaSeconds: speedBytesPerSecond > 0 ? Math.ceil(remainingBytes / speedBytesPerSecond) : null
      })
    );
  }, [transferStatus]);

  useEffect(() => () => snippetObserver.cancel(), [snippetObserver]);
  useEffect(() => {
    const pending = snippetObserver.observe(history, autoCopyTextSnippets);
    if (!pending) return;
    void (async () => {
      try {
        const text = await invokeCommand<string>("read_received_text", { transferId: pending.target.id });
        if (!pending.current()) return;
        await copyTextToClipboard(text);
        if (pending.current()) setToast(t("文本已自动复制（{name}）", { name: pending.target.root_name }));
      } catch {
        // 系统可能拒绝后台剪贴板操作，仍可在记录页手动复制。
      }
    })();
  }, [history, autoCopyTextSnippets, snippetObserver, t]);

  function setTextSnippetAutoCopy(enabled: boolean) {
    if (!enabled) snippetObserver.cancel();
    setAutoCopyTextSnippetsState(enabled);
    writeTextSnippetAutoCopy(enabled);
  }

  const dropRef = useRef({ trustedNearbyDevices, applyPickedPaths, sendDroppedPathsTo, t });
  React.useLayoutEffect(() => {
    dropRef.current = { trustedNearbyDevices, applyPickedPaths, sendDroppedPathsTo, t };
  });

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;

    if (!desktopRuntime) {
      setDragDropReady(false);
      return;
    }

    void bindWindowDragDrop({
      onActiveChange: active => { if (!cancelled) setDragActive(active && !dropBlocked()); },
      onDrop: (paths, position) => {
        if (cancelled || dropBlocked()) return;
        const current = dropRef.current;
        const ratio = window.devicePixelRatio || 1;
        const deviceId = deviceIdAtDropPosition(position, ratio);
        const device = deviceId ? current.trustedNearbyDevices.find((d) => d.id === deviceId) : null;
        if (device) {
          void current.sendDroppedPathsTo(device, paths).catch((nextError) =>
            setError(errorMessage(nextError))
          );
          return;
        }
        void current.applyPickedPaths(paths).catch((nextError) => setError(errorMessage(nextError)));
      },
      onError: (message) => {
        if (cancelled) return;
        setDragDropReady(false);
        setError(dropRef.current.t("拖放初始化失败：{detail}", { detail: message }));
      }
    }).then((nextUnlisten) => {
      if (!nextUnlisten) return;
      if (cancelled) {
        nextUnlisten();
        return;
      }
      unlisten = nextUnlisten;
      setDragDropReady(true);
    });

    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [desktopRuntime]);

  // ---------------------------------------------------------
  // 核心 API 调用 / Core API Invocations
  // ---------------------------------------------------------

  async function refreshReceiveState(options: { includeDiagnostics?: boolean; includeDirectoryState?: boolean } = {}) {
    await Promise.all([
      refreshRealtimeState(),
      options.includeDiagnostics ? refreshDiagnosticsState() : Promise.resolve(),
      options.includeDirectoryState ? refreshDirectoryState() : Promise.resolve()
    ]);
  }

  async function refreshRealtimeState() {
    if (realtimeRefreshInFlight.current) return;
    realtimeRefreshInFlight.current = true;
    const revision = promptRevision.current;
    try {
      const nextSnapshot = await invokeCommand<DesktopRealtimeSnapshotDto>("get_desktop_realtime_snapshot");
      if (revision !== promptRevision.current) return;
      const reportId = nextSnapshot.receive_report?.history_id ?? null;
      // A short transfer can complete entirely between ticks. Fetch its local
      // record straight away even when we never saw the active phase.
      if (lastCompletedReceive.current !== undefined && reportId && reportId !== lastCompletedReceive.current) {
        void refreshTransfers().catch(() => undefined);
      }
      lastCompletedReceive.current = reportId;
      setReportsReady(true);
      setReceiveStatus((current) => keepIfEqual(current, nextSnapshot.receive_status));
      setReceiveSession((current) => keepIfEqual(current, nextSnapshot.receive_session));
      setReceiveReport((current) => keepIfEqual(current, nextSnapshot.receive_report));
      setPendingReceiveOffer((current) => keepIfEqual(current, nextSnapshot.pending_receive_offer));
      setPendingPairingRequest((current) => keepIfEqual(current, nextSnapshot.pending_pairing_request));
      setTransferStatus((current) => keepIfEqual(current, nextSnapshot.transfer_status));
      const send = nextSnapshot.send_transfer_status;
      if (send && send.updated_at_ms >= sendStartedAt.current) {
        setSendTransferStatus(current => keepIfEqual(current, send));
      } else if (!send) setSendTransferStatus(null);
      setReceiveTransferStatus((current) => keepIfEqual(current, nextSnapshot.receive_transfer_status ?? null));
      if (nextSnapshot.pending_receive_offer || !isTransferActivePhase(nextSnapshot.receive_transfer_status?.phase ?? "")) {
        setAcceptedOffer(null);
      }
      setDiscoveryStatus((current) => keepIfEqual(current, nextSnapshot.discovery_status));
    } finally {
      realtimeRefreshInFlight.current = false;
    }
  }

  async function refreshDiagnosticsState() {
    if (diagnosticsRefreshInFlight.current) return;
    diagnosticsRefreshInFlight.current = true;
    try {
      const diagnostics = await invokeCommand<ReceivePortDiagnosticsDto>("get_receive_port_diagnostics");
      setReceiveDiagnostics((current) => keepIfEqual(current, diagnostics));
      lastDiagnosticsRefreshAt.current = Date.now();
    } finally {
      diagnosticsRefreshInFlight.current = false;
    }
  }

  async function refreshDirectoryState() {
    if (directoryRefreshInFlight.current) return;
    directoryRefreshInFlight.current = true;
    try {
      const results = await Promise.allSettled([
        invokeCommand<DeviceDto[]>("list_nearby_devices"),
        invokeCommand<TrustedDeviceDto[]>("list_trusted_devices"),
        refreshTransfers(),
        invokeCommand<string[]>("prune_staged_bundles").catch(() => undefined)
          .then(() => invokeCommand<ReceivedBundleDto[]>("list_staged_bundles"))
      ]);
      const [devices, trusted, , bundles] = results;
      if (devices.status === "fulfilled") setNearbyDevices(current => keepIfEqual(current, devices.value));
      if (trusted.status === "fulfilled") setTrustedDevices(current => keepIfEqual(current, trusted.value));
      if (bundles.status === "fulfilled") setStagedBundles(current => keepIfEqual(current, bundles.value));
      setDirectoryReady(true);
      lastDirectoryRefreshAt.current = Date.now();
      const failure = results.find(result => result.status === "rejected");
      if (failure) throw failure.reason;
    } finally {
      directoryRefreshInFlight.current = false;
    }
  }

  async function refreshTransfers() {
    // Monotonic id: a slow stale response (e.g. a poll racing a delete) must
    // never overwrite the result of a newer request.
    const requestId = ++transfersRefreshSeq.current;
    const nextTransfers = await invokeCommand<TransferDto[]>("list_transfers");
    if (requestId !== transfersRefreshSeq.current) return;
    setTransfers((current) => keepIfEqual(current, nextTransfers));
  }

  async function startReceive(options: { receiveDirOverride?: string; receivePortOverride?: number; silent?: boolean; quiet?: boolean } = {}) {
    const silent = options.silent ?? false;
    const requestedPort = options.receivePortOverride ?? parseReceivePortValue(bindPort);
    if (requestedPort === null) {
      setError("端口必须是 1-65535");
      return;
    }

    if (!silent) setBusy("receive");
    setError(null);
    setReceiveReport(null);
    try {
      const session = await invokeCommand<ReceiveSessionDto>("start_receive_once", {
        bindHost: "0.0.0.0",
        port: requestedPort,
        receiveDir: options.receiveDirOverride ?? receiveDir
      });
      setReceiveSession(session);
      setBindPort(String(portFromBindAddr(session.bind_addr) ?? requestedPort));
      setReceiveStatus("等待接收中");
      if (!options.quiet) setToast(silent ? "已自动打开收件" : "收件已打开");
      await refreshDiagnosticsState();
    } catch (nextError) {
      setError(errorMessage(nextError));
    } finally {
      if (!silent) setBusy(null);
    }
  }

  /** 有没有正在收的东西（来件等你决定、已接受、传输、校验中）：这时不能为了改设置重开收件 */
  function receiveInFlight() {
    return Boolean(pendingReceiveOffer || (receiveTransferStatus && isTransferActivePhase(receiveTransferStatus.phase)));
  }

  /** 收件服务启动时就定下了保存位置、端口和跨网模式。收件开着时改了它们，静默重开一次收件让新设置马上生效；
      设置页在 receiveInFlight() 时不让改，所以这里不会打断正在收的东西。 */
  async function reopenReceive(next: { receiveDir?: string; receivePort?: number } = {}) {
    if (!receiveSession || receiveInFlight()) return;
    try {
      await invokeCommand<void>("stop_receive_once");
    } catch (nextError) {
      setError(errorMessage(nextError));
      return;
    }
    setReceiveSession(null);
    await startReceive({ receiveDirOverride: next.receiveDir, receivePortOverride: next.receivePort, silent: true, quiet: true });
  }

  async function stopReceive() {
    setBusy("stop-receive");
    setError(null);
    try {
      await invokeCommand<void>("stop_receive_once");
      setReceiveSession(null);
      setPendingReceiveOffer(null);
      setReceiveStatus("收件已关闭");
      setToast("收件已关闭");
      await refreshReceiveState({ includeDiagnostics: true, includeDirectoryState: true });
    } catch (nextError) {
      setError(errorMessage(nextError));
    } finally {
      setBusy(null);
    }
  }

  async function cancelCurrentTransfer(direction: "send" | "receive") {
    setBusy("cancel-transfer");
    setError(null);
    try {
      if (direction === "receive") {
        await invokeCommand<void>("stop_receive_once");
        setReceiveSession(null);
        setPendingReceiveOffer(null);
        setReceiveStatus("正在取消接收");
        setToast("正在取消接收");
      } else {
        await invokeCommand<void>("cancel_current_transfer");
        setToast("正在取消发送");
      }
      await refreshReceiveState({ includeDiagnostics: true, includeDirectoryState: true }).catch(() => undefined);
      return true;
    } catch (nextError) {
      setError(errorMessage(nextError));
      return false;
    } finally {
      // 若底层发送仍在收尾，保持忙碌态，避免队列下一项过早抢跑
      setBusy(sendInFlightRef.current ? "send" : null);
    }
  }

  async function openTransferLocation(transfer: TransferDto) {
    setBusy("open");
    setError(null);
    try {
      await invokeCommand<void>("open_transfer_location", { transferId: transfer.id });
    } catch (nextError) {
      setError(errorMessage(nextError));
    } finally {
      setBusy(null);
    }
  }

  async function deleteTransfer(transfer: TransferDto) {
    setBusy("history");
    setError(null);
    try {
      await invokeCommand<void>("delete_transfer", { transferId: transfer.id });
      setSelectedTransferId((current) => (current === transfer.id ? null : current));
      await refreshTransfers();
    } catch (nextError) {
      setError(errorMessage(nextError));
    } finally {
      setBusy(null);
    }
  }

  async function clearTransferHistory(ids: string[]) {
    if (!ids.length || busy) return false;
    setBusy("history");
    setError(null);
    try {
      await invokeCommand<void>("clear_transfer_history", { transferIds: ids });
      setSelectedTransferId(current => current && ids.includes(current) ? null : current);
      setTransfers(current => current?.filter(item => !ids.includes(item.id)) ?? null);
      setToast("已清空传输记录");
      void refreshTransfers().catch(cause => setError(errorMessage(cause)));
      return true;
    } catch (nextError) {
      setError(errorMessage(nextError));
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function requestPairing(device: DeviceDto) {
    if (pairingTarget || !device.pairing_code) return;
    setPairingTarget(device);
    setBusy("pair");
    setError(null);
    try {
      const trusted = await invokeCommand<TrustedDeviceDto>("request_device_pairing", {
        deviceId: device.id, expectedPairingCode: device.pairing_code
      });
      setTrustedDevices(items => [trusted, ...items.filter(row => row.device_id !== trusted.device_id)]);
      setSelectedDeviceId(trusted.device_id);
      setSelectedDeviceSnapshot({
        ...device,
        trust_state: "Trusted",
        pairing_code: trusted.pairing_code
      });
      setConnectionCodeOpen(false);
      setConnectionCode("");
      setToast(t("配对完成：{name}", { name: trusted.device_name }));
      await refreshReceiveState({ includeDirectoryState: true }).catch(() => undefined);
    } catch (nextError) {
      setError(errorMessage(nextError));
    } finally {
      setPairingTarget(null);
      setBusy(null);
    }
  }

  async function respondPairingRequest(accept: boolean) {
    const request = pendingPairingRequest;
    if (!request || responding.current.has(request.decision_id)) return;
    responding.current.add(request.decision_id);
    setBusy("pair");
    setError(null);
    try {
      await invokeCommand<void>("respond_pairing_request", {
        accept, decisionId: request.decision_id, requestId: request.request_id
      });
      promptRevision.current++;
      setPendingPairingRequest(current => current?.decision_id === request.decision_id ? null : current);
      setToast(accept ? "已接受配对" : "已拒绝配对");
    } catch (nextError) {
      setError(errorMessage(nextError));
    } finally {
      await refreshReceiveState({ includeDirectoryState: true }).catch(() => undefined);
      responding.current.delete(request.decision_id);
      setBusy(null);
    }
  }

  /** 解除配对；成功返回 true，提示由调用的页面按设备名给出 */
  async function forgetTrustedDevice(device: TrustedDeviceDto): Promise<boolean> {
    setBusy("forget");
    setError(null);
    try {
      await invokeCommand<void>("forget_trusted_device", { deviceId: device.device_id });
      if (selectedDeviceId === device.device_id) {
        setSelectedDeviceId(null);
        setSelectedDeviceSnapshot(null);
      }
      await refreshReceiveState({ includeDirectoryState: true });
      return true;
    } catch (nextError) {
      setError(errorMessage(nextError));
      return false;
    } finally {
      setBusy(null);
    }
  }

  /** 改备注名，留空就清掉；成功返回 true，提示由调用的页面给出 */
  async function setTrustedDeviceAlias(deviceId: string, alias: string): Promise<boolean> {
    setBusy("forget");
    setError(null);
    try {
      await invokeCommand<TrustedDeviceDto>("set_trusted_device_alias", { deviceId, alias });
      await refreshReceiveState({ includeDirectoryState: true });
      return true;
    } catch (nextError) {
      setError(errorMessage(nextError));
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function respondReceiveOffer(accept: boolean): Promise<boolean> {
    const offer = pendingReceiveOffer;
    if (!offer || responding.current.has(offer.decision_id)) return false;
    responding.current.add(offer.decision_id);
    setBusy("receive");
    setError(null);
    try {
      await invokeCommand<void>("respond_receive_offer", {
        accept, decisionId: offer.decision_id, transferId: offer.transfer_id
      });
      promptRevision.current++;
      setPendingReceiveOffer(current => current?.decision_id === offer.decision_id ? null : current);
      setAcceptedOffer(accept ? offer : null);
      setToast(accept ? "已接受传输" : "已拒绝传输");
      return true;
    } catch (nextError) {
      setError(errorMessage(nextError));
      return false;
    } finally {
      await refreshReceiveState().catch(() => undefined);
      responding.current.delete(offer.decision_id);
      setBusy(null);
    }
  }

  async function copyConnectionCode() {
    if (!receiveSession?.connection_code) return;
    setError(null);
    try {
      await copyTextToClipboard(receiveSession.connection_code);
      setToast("连接码已复制");
    } catch (nextError) {
      setError(errorMessage(nextError));
    }
  }

  // ---------------------------------------------------------
  // 本地桥与资料包功能 / Local Bridge & Bundle Functions
  // ---------------------------------------------------------

  // ---------------------------------------------------------
  // 暴露的值 / Exposed Values
  // ---------------------------------------------------------

  const value: AppContextType = {
    snapshot,
    updateInfo,
    appVersion,
    updateState,
    checkUpdatesNow,
    selectedPaths,
    manualPaths,
    manualBundleType,
    manualBundleSourcePath,
    manualBundleDisplayName,
    manualBundleSourceApp,
    createdManualBundle,
    connectionCode,
    receiveDir,
    receivePolicy,
    bindPort,
    directoryReady,
    reportsReady,
    deviceNameInput,
    plan,
    scanStatus,
    sendReport,
    nearbyDevices,
    discoveryStatus,
    receiveSession,
    receiveInFlight: receiveInFlight(),
    receiveDiagnostics,
    receiveStatus,
    receiveReport,
    pendingReceiveOffer,
    acceptedOffer,
    pairingTarget,
    pendingPairingRequest,
    transferStatus,
    sendTransferStatus,
    receiveTransferStatus,
    transfers,
    trustedDevices,
    stagedBundles,
    selectedTransferId,
    selectedDeviceId,
    selectedDeviceSnapshot,
    selectedDevice,
    connectionCodeOpen,
    localBridgeStatus,
    localBridgeAuthorizations,
    localBridgePendingActions,
    localBridgeActionResults,
    localBridgeCheck,
    mode,
    appearance,
    locale,
    dragActive,
    dragDropReady,
    busy,
    error,
    toast,
    transferMetrics,

    setManualPaths,
    setManualBundleType,
    setManualBundleDisplayName,
    setManualBundleSourceApp,
    setConnectionCode,
    setBindPort,
    setDeviceNameInput,
    setSelectedTransferId,
    setSelectedDeviceId,
    setConnectionCodeOpen,
    setMode,
    setAppearance,
    setLocale,
    t,
    setError,
    setToast,

    refreshSnapshot,
    refreshReceiveState,
    pickFiles,
    pickFolders,
    chooseManualBundleSourceDir,
    createManualBundleForSend,
    removePath,
    clearQueue,
    chooseReceiveDir,
    resetReceiveDir,
    saveReceivePort,
    sendLimitInput,
    setSendLimitInput,
    saveSendLimit,
    updateOrganizeByDevice, updateDiscoveryEnabled, updateIrohReceiveMode,
    updateReceivePolicy,
    saveDeviceName,
    openPath,
    scanPaths,
    startReceive,
    stopReceive,
    sendFilesToDevice,
    sendCurrentTransfer,
    sendDroppedPathsTo,
    sendPathsToCode,
    sendQueue,
    sendTargetId,
    canPauseSend,
    pauseCurrentTransfer,
    resumeQueuedSendById,
    cancelQueuedSend,
    clearSendQueue,
    cancelCurrentTransfer,
    resendTransfer,
    openTransferLocation,
    deleteTransfer,
    clearTransferHistory,
    requestPairing,
    respondPairingRequest,
    forgetTrustedDevice,
    setTrustedDeviceAlias,
    autoCopyTextSnippets,
    setTextSnippetAutoCopy,
    respondReceiveOffer,
    copyConnectionCode,

    runLocalBridgeSelfCheck,
    confirmLocalBridgeAuthorization,
    removeLocalBridgePendingAction,
    respondLocalBridgePendingAction,
    revokeLocalBridgeAuthorization,
    pruneLocalBridgeAuthorizations,
    importCurrentStagedBundle,
    rollbackCurrentBundle,
    deleteCurrentStagedBundle
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useAppContext() {
  const context = useContext(AppContext);
  if (context === undefined) {
    throw new Error("useAppContext 必须在 AppProvider 中使用");
  }
  return context;
}
