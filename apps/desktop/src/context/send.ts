import { useEffect, useRef, useState } from "react";
import {
  retryableSendError, dequeueSend, enqueueSend, errorMessage, isCancelMessage, loadSendQueue, MAX_SEND_QUEUE,
  queuedSendLabel, resumeQueuedSend, saveSendQueue, uniquePaths, type BusyMode,
  type QueuedSend, type QueuedSendKind
} from "./helpers";
import { invokeCommand } from "../tauri";
import type { Translate } from "../i18n";
import type { DeviceDto, SendReportDto, TransferDto } from "../types";

export type SendOutcome = "succeeded" | "cancelled" | "failed" | "queued";

interface ActiveSend {
  entry: QueuedSend;
  fromQueue: boolean;
  pause?: Promise<boolean>;
}

interface SendDeps {
  onSendStart: () => void;
  busy: BusyMode | null;
  transferPaths: string[];
  selectedDevice: DeviceDto | null;
  connectionCode: string;
  setSelectedDeviceId: (id: string) => void;
  setConnectionCodeOpen: (open: boolean) => void;
  setConnectionCode: (code: string) => void;
  setBusy: (busy: BusyMode | null) => void;
  setError: (error: string | null) => void;
  setToast: (toast: string) => void;
  setSendReport: (report: SendReportDto | null) => void;
  refreshTransfers: () => Promise<void>;
  cancelSend: () => Promise<boolean>;
  t: Translate;
}

export function useSendDomain({
  busy, transferPaths, selectedDevice, connectionCode, onSendStart, setSelectedDeviceId, setConnectionCodeOpen,
  setConnectionCode, setBusy, setError, setToast, setSendReport, refreshTransfers, cancelSend, t
}: SendDeps) {
  const [sendQueue, setSendQueue] = useState(loadSendQueue);
  const queueRef = useRef(sendQueue);
  const queueFlushInFlight = useRef(false);
  const sendInFlightRef = useRef(false);
  const queueSeq = useRef(0);
  const activeSendRef = useRef<ActiveSend | null>(null);
  // undefined = no target from this UI, null = receive code. The selected peer can
  // change while a different peer's transfer is still running.
  const [sendTargetId, setSendTargetId] = useState<string | null | undefined>();
  const [canPauseSend, setCanPauseSend] = useState(false);

  function beginSend(targetId: string | null, mode: "send" | "resend") {
    sendInFlightRef.current = true;
    setSendTargetId(targetId);
    setCanPauseSend(mode === "send");
    setBusy(mode);
    setError(null);
    setSendReport(null);
    onSendStart();
  }

  function endSend() {
    activeSendRef.current = null;
    sendInFlightRef.current = false;
    setCanPauseSend(false);
    setBusy(null);
  }

  async function runSend(entry: QueuedSend, successToast: string, fromQueue = false): Promise<SendOutcome> {
    const { kind, target, pathsText, paths } = entry;
    const active: ActiveSend = { entry, fromQueue };
    activeSendRef.current = active;
    beginSend(kind === "device" ? target : null, "send");
    try {
      const command = kind === "device" ? "send_paths_to_device" : "send_paths_to_code";
      const selection = paths ? { paths } : { pathsText };
      const args = kind === "device"
        ? { deviceId: target, expectedFingerprint: entry.fingerprint, enqueuedAtMs: entry.enqueuedAtMs, ...selection }
        : { connectionCode: target, ...selection };
      const report = await invokeCommand<SendReportDto>(command, args);
      setSendReport(report);
      setToast(t("{what}：{n} 个文件", { what: successToast, n: report.file_count }));
      return "succeeded";
    } catch (nextError) {
      const message = errorMessage(nextError);
      if (isCancelMessage(message)) {
        // A successful cancel request alone is insufficient. Wait for the transfer
        // itself to stop before publishing a resumable entry.
        if (active.pause && await active.pause) {
          const paused = { ...entry, inFlight: false, paused: true };
          updateQueue(current => fromQueue
            ? current.map(item => item.id === entry.id ? paused : item)
            : enqueueSend(current, paused));
          setToast(t("已暂停：{name}", { name: entry.label }));
          return "queued";
        }
        setToast("传输已取消");
        return "cancelled";
      }
      setError(message);
      if (fromQueue && !active.pause && (entry.retryOf ?? 0) < 1 && retryableSendError(message)) {
        updateQueue(current => enqueueSend(current.filter(row => row.id !== entry.id), {
          ...entry, inFlight: false, retryOf: 1
        }));
        return "queued";
      }
      return "failed";
    } finally {
      setCanPauseSend(false);
      await refreshTransfers().catch(() => undefined);
      endSend();
    }
  }

  async function resendTransfer(transfer: TransferDto) {
    if (sendInFlightRef.current || busy !== null) return;
    beginSend(transfer.peer_device_id, "resend");
    try {
      const report = await invokeCommand<SendReportDto>("resend_transfer", { transferId: transfer.id });
      setSendReport(report);
      setToast(t("重发完成：{n} 个文件", { n: report.file_count }));
    } catch (error) {
      const message = errorMessage(error);
      if (isCancelMessage(message)) setToast("传输已取消");
      else setError(message);
    } finally {
      await refreshTransfers().catch(() => undefined);
      endSend();
    }
  }

  async function sendFilesToDevice(device: DeviceDto) {
    await dispatchSend("device", device.id, transferPaths, t("已发送到 {name}", { name: device.name }), device.public_key_fingerprint);
  }

  async function sendCurrentTransfer(textSnippet?: string): Promise<SendOutcome> {
    const kind = connectionCode ? "code" : "device";
    const target = connectionCode || selectedDevice?.id;
    if (!target) {
      setError("选择接收设备或填入对方连接码");
      return "failed";
    }

    let payload = transferPaths;
    if (textSnippet?.trim()) {
      try {
        const snippetPath = await invokeCommand<string>("stage_text_snippet", { text: textSnippet });
        payload = uniquePaths([snippetPath, ...payload]);
      } catch (error) {
        setError(errorMessage(error));
        return "failed";
      }
    }
    const successToast = kind === "device" ? t("已发送到 {name}", { name: selectedDevice?.name ?? "" }) : t("发送完成");
    return dispatchSend(kind, target, payload, successToast, selectedDevice?.public_key_fingerprint);
  }

  // 统一发送入口：空闲直发，忙线入队（函数式更新避免快速连点覆盖）
  async function dispatchSend(
    kind: QueuedSendKind, target: string, paths: string[], successToast: string, fingerprint?: string | null
  ): Promise<SendOutcome> {
    if (!paths.length || paths.some(path => !path.trim())) {
      setError("未选择文件");
      return "failed";
    }
    if (kind === "device" && !fingerprint) {
      setError("设备身份已变更，已停止发送");
      return "failed";
    }
    const entry = queueEntry(kind, target, paths);
    if (kind === "device" && fingerprint) entry.fingerprint = fingerprint;
    if (busy !== null || sendInFlightRef.current || queueFlushInFlight.current || dequeueSend(queueRef.current).head) {
      if (!addToQueue(entry)) {
        setError(t("队列已满（最多 {n} 项）", { n: MAX_SEND_QUEUE }));
        return "failed";
      }
      setToast(t("已加入队列：{name}", { name: entry.label }));
      return "queued";
    }
    return runSend(entry, successToast);
  }

  function queueEntry(kind: QueuedSendKind, target: string, paths: string[]): QueuedSend {
    const pathsText = paths.join("\n");
    return { id: `queue-${Date.now()}-${++queueSeq.current}`, kind, target, pathsText, paths,
      label: queuedSendLabel(paths, t), enqueuedAtMs: Date.now() };
  }

  function updateQueue(update: (current: QueuedSend[]) => QueuedSend[]) {
    const next = update(queueRef.current);
    queueRef.current = next;
    setSendQueue(next);
    saveSendQueue(next);
  }

  function addToQueue(entry: QueuedSend) {
    const active = activeSendRef.current;
    const reserved = active?.pause && !active.fromQueue ? 1 : 0;
    if (queueRef.current.length + reserved >= MAX_SEND_QUEUE) return false;
    updateQueue((current) => enqueueSend(current, entry));
    return true;
  }

  // 拖文件到侧栏设备行：跳过组合框状态，直接发往该设备
  async function sendDroppedPathsTo(device: DeviceDto, paths: string[]): Promise<SendOutcome> {
    const payload = uniquePaths(paths);
    if (payload.length === 0) return "failed";
    setSelectedDeviceId(device.id);
    setConnectionCodeOpen(false);
    setConnectionCode("");
    return dispatchSend("device", device.id, payload, t("已发送到 {name}", { name: device.name }), device.public_key_fingerprint);
  }

  // 按对方的收件码发送（对方不在附近、走跨网时）：同样走队列
  async function sendPathsToCode(code: string, paths: string[]): Promise<SendOutcome | null> {
    const target = code.trim();
    const payload = uniquePaths(paths);
    if (!target || payload.length === 0) return null;
    return dispatchSend("code", target, payload, t("发送完成"));
  }

  // 空闲时自动出队发送：执行前仅标记 inFlight，完成后再移出，防止崩溃丢失任务
  useEffect(() => {
    if (busy !== null || sendInFlightRef.current || queueFlushInFlight.current) return;
    const { head } = dequeueSend(sendQueue);
    if (!head) return;
    queueFlushInFlight.current = true;
    updateQueue((current) =>
      current.map((entry) => (entry.id === head.id ? { ...entry, inFlight: true } : entry))
    );
    void runSend(head, t("队列发送完成（{name}）", { name: head.label }), true)
      .then(outcome => {
        queueFlushInFlight.current = false;
        updateQueue(current => outcome === "queued"
          ? [...current]
          : current.filter(entry => entry.id !== head.id));
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy, sendQueue]);

  async function pauseCurrentTransfer() {
    const active = activeSendRef.current;
    if (!active || active.pause || !canPauseSend) return;
    if (!active.fromQueue && queueRef.current.length >= MAX_SEND_QUEUE) {
      setError(t("队列已满（最多 {n} 项），无法暂停回队", { n: MAX_SEND_QUEUE }));
      return;
    }
    setCanPauseSend(false);
    active.pause = cancelSend();
    if (!(await active.pause) && activeSendRef.current === active) {
      active.pause = undefined;
      setCanPauseSend(true);
    }
  }

  function resumeQueuedSendById(id: string) {
    updateQueue((current) => resumeQueuedSend(current, id));
  }

  function cancelQueuedSend(id: string) {
    updateQueue((current) => current.filter((entry) => entry.inFlight || entry.id !== id));
  }

  function clearSendQueue() {
    updateQueue((current) => current.filter((entry) => entry.inFlight));
  }


  return { sendQueue, sendTargetId, canPauseSend, resendTransfer, sendInFlightRef, sendCurrentTransfer, sendFilesToDevice, sendDroppedPathsTo, sendPathsToCode,
    pauseCurrentTransfer, resumeQueuedSendById, cancelQueuedSend, clearSendQueue };
}
