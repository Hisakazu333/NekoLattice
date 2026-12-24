import { useEffect, useRef, useState } from "react";
import {
  dequeueSend, enqueueSend, errorMessage, isCancelMessage, loadSendQueue, MAX_SEND_QUEUE,
  queuedSendLabel, resumeQueuedSend, saveSendQueue, uniquePaths, type BusyMode,
  type ComposerMode, type QueuedSend, type QueuedSendKind
} from "./helpers";
import { invokeCommand } from "../tauri";
import type { Translate } from "../i18n";
import type { DeviceDto, SendReportDto } from "../types";

export type SendOutcome = "succeeded" | "cancelled" | "failed" | "queued";

interface SendDeps {
  busy: BusyMode | null;
  transferPaths: string[];
  selectedDevice: DeviceDto | null;
  connectionCode: string;
  setSelectedDeviceId: (id: string) => void;
  setConnectionCodeOpen: (open: boolean) => void;
  setConnectionCode: (code: string) => void;
  setBusy: (busy: BusyMode | null) => void;
  setMode: (mode: ComposerMode) => void;
  setError: (error: string | null) => void;
  setToast: (toast: string) => void;
  setSendReport: (report: SendReportDto | null) => void;
  refreshTransfers: () => Promise<void>;
  cancelSend: () => Promise<boolean>;
  t: Translate;
}

export function useSendDomain({
  busy, transferPaths, selectedDevice, connectionCode, setSelectedDeviceId, setConnectionCodeOpen,
  setConnectionCode, setBusy, setMode, setError, setToast, setSendReport, refreshTransfers, cancelSend, t
}: SendDeps) {
  const [sendQueue, setSendQueue] = useState(loadSendQueue);
  const queueRef = useRef(sendQueue);
  const queueFlushInFlight = useRef(false);
  const sendInFlightRef = useRef(false);
  const queueSeq = useRef(0);
  const activeSendRef = useRef<Pick<QueuedSend, "kind" | "target" | "pathsText"> | null>(null);

  // 共享发送内核：设备或连接码，直接发送与队列出队共用
  // 返回执行结果供队列自动重试判定（不再吞掉失败状态）
  async function runSend(
    kind: QueuedSendKind,
    target: string,
    pathsText: string,
    successToast: string
  ): Promise<"succeeded" | "cancelled" | "failed"> {
    activeSendRef.current = { kind, target, pathsText };
    sendInFlightRef.current = true;
    setBusy("send");
    setError(null);
    setSendReport(null);
    try {
      const command = kind === "device" ? "send_paths_to_device" : "send_paths_to_code";
      const args =
        kind === "device"
          ? { deviceId: target, pathsText }
          : { connectionCode: target, pathsText };
      const report = await invokeCommand<SendReportDto>(command, args);
      setSendReport(report);
      setToast(t("{what}：{n} 个文件", { what: successToast, n: report.file_count }));
      await refreshTransfers().catch(() => undefined);
      return "succeeded";
    } catch (nextError) {
      setMode("send");
      const message = errorMessage(nextError);
      if (isCancelMessage(message)) {
        setToast("传输已取消");
        await refreshTransfers().catch(() => undefined);
        return "cancelled";
      }
      setError(message);
      await refreshTransfers().catch(() => undefined);
      return "failed";
    } finally {
      activeSendRef.current = null;
      sendInFlightRef.current = false;
      setBusy(null);
    }
  }

  async function sendFilesToDevice(device: DeviceDto) {
    await dispatchSend("device", device.id, transferPaths.join("\n"), t("已发送到 {name}", { name: device.name }));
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
    return dispatchSend(kind, target, payload.join("\n"), successToast);
  }

  // 统一发送入口：空闲直发，忙线入队（函数式更新避免快速连点覆盖）
  async function dispatchSend(
    kind: QueuedSendKind, target: string, pathsText: string, successToast: string
  ): Promise<SendOutcome> {
    if (!pathsText.trim()) {
      setError("未选择文件");
      return "failed";
    }
    if (busy !== null || sendInFlightRef.current || queueFlushInFlight.current) {
      const entry = queueEntry(kind, target, pathsText);
      if (!addToQueue(entry)) {
        setError(t("队列已满（最多 {n} 项）", { n: MAX_SEND_QUEUE }));
        return "failed";
      }
      setToast(t("已加入队列：{name}", { name: entry.label }));
      return "queued";
    }
    return runSend(kind, target, pathsText, successToast);
  }

  function queueEntry(kind: QueuedSendKind, target: string, pathsText: string): QueuedSend {
    return { id: `queue-${Date.now()}-${++queueSeq.current}`, kind, target, pathsText,
      label: queuedSendLabel(pathsText, t), enqueuedAtMs: Date.now() };
  }

  function updateQueue(update: (current: QueuedSend[]) => QueuedSend[]) {
    const next = update(queueRef.current);
    queueRef.current = next;
    setSendQueue(next);
    saveSendQueue(next);
  }

  function addToQueue(entry: QueuedSend) {
    if (queueRef.current.length >= MAX_SEND_QUEUE) return false;
    updateQueue((current) => enqueueSend(current, entry));
    return true;
  }

  // 拖文件到侧栏设备行：跳过组合框状态，直接发往该设备
  async function sendDroppedPathsTo(device: DeviceDto, paths: string[]) {
    const payload = uniquePaths(paths);
    if (payload.length === 0) return;
    setSelectedDeviceId(device.id);
    setConnectionCodeOpen(false);
    setConnectionCode("");
    await dispatchSend("device", device.id, payload.join("\n"), t("已发送到 {name}", { name: device.name }));
  }

  // 按对方的收件码发送（对方不在附近、走跨网时）：同样走队列
  async function sendPathsToCode(code: string, paths: string[]): Promise<SendOutcome | null> {
    const target = code.trim();
    const payload = uniquePaths(paths);
    if (!target || payload.length === 0) return null;
    return dispatchSend("code", target, payload.join("\n"), t("发送完成"));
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
    void runSend(head.kind, head.target, head.pathsText, t("队列发送完成（{name}）", { name: head.label }))
      .then((outcome) => {
        updateQueue((current) => {
          const withoutHead = current.filter((entry) => entry.id !== head.id);
          // 仅非取消失败且未超重试上限时自动重试一次
          if (outcome === "failed" && (head.retryOf ?? 0) < 1) {
            return enqueueSend(withoutHead, {
              ...head,
              inFlight: false,
              retryOf: (head.retryOf ?? 0) + 1
            });
          }
          return withoutHead;
        });
      })
      .finally(() => {
        queueFlushInFlight.current = false;
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy, sendQueue]);

  async function pauseCurrentTransfer() {
    const active = activeSendRef.current;
    if (!active) return;
    const entry = { ...queueEntry(active.kind, active.target, active.pathsText), paused: true };
    if (!addToQueue(entry)) {
      setError(t("队列已满（最多 {n} 项），无法暂停回队", { n: MAX_SEND_QUEUE }));
      return;
    }
    if (await cancelSend()) setToast(t("已暂停：{name}", { name: entry.label }));
    else cancelQueuedSend(entry.id);
  }

  function resumeQueuedSendById(id: string) {
    updateQueue((current) => resumeQueuedSend(current, id));
  }

  function cancelQueuedSend(id: string) {
    updateQueue((current) => current.filter((entry) => entry.id !== id));
  }

  function clearSendQueue() {
    updateQueue((current) => current.filter((entry) => entry.inFlight));
  }


  return { sendQueue, sendInFlightRef, sendCurrentTransfer, sendFilesToDevice, sendDroppedPathsTo, sendPathsToCode,
    pauseCurrentTransfer, resumeQueuedSendById, cancelQueuedSend, clearSendQueue };
}
