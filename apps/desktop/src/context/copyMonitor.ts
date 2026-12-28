import { liveCopy, type CopyTask } from "../pages/workspace/copy.ts";

/** One poll per window, including after a webview reload. The host owns task
 * lifetime. React subscriptions never send cancel and never retain picker paths. */
export function createCopyMonitor(read: () => Promise<CopyTask[]>) {
  let tasks: readonly CopyTask[] = [];
  let picker: string | null = null;
  const calls = new Set<string>();
  const listeners = new Set<() => void>();
  let version = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let active = false;
  let reading = false;

  const emit = () => listeners.forEach(listener => listener());
  const poll = async () => {
    clearTimeout(timer);
    if (reading || !active) return;
    reading = true;
    const stamp = version;
    let failed = false;
    try {
      const result = await read();
      if (version !== stamp || !active) return;
      if (picker && result.some(row => row.id === picker && row.phase !== "pick")) picker = null;
      if (JSON.stringify(result) !== JSON.stringify(tasks)) {
        tasks = result;
        emit();
      }
    } catch {
      // A temporarily unavailable IPC endpoint is not a cancelled transfer.
      failed = true;
    } finally {
      reading = false;
      if (active) {
        if (stamp !== version) void poll();
        else if (failed || calls.size || tasks.length) {
          const live = tasks.some(liveCopy);
          const idle = tasks.every(row => row.state === "failed");
          timer = setTimeout(poll, failed ? 1800 : calls.size || live ? 240 : idle ? 5000 : 700);
        }
      }
    }
  };

  const refresh = () => { version++; void poll(); };
  return {
    get: () => tasks,
    picking: () => !!picker || tasks.some(task => task.phase === "pick" && liveCopy(task)),
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    connect() {
      active = true;
      refresh();
      return () => {
        active = false;
        clearTimeout(timer);
        version++;
      };
    },
    refresh,
    async start(id: string, submit: () => Promise<string | null>) {
      if (picker || calls.has(id) || tasks.some(row => row.id === id || row.phase === "pick" && liveCopy(row))) return null;
      calls.add(id);
      picker = id;
      emit();
      try {
        const promise = submit();
        refresh();
        return await promise;
      } finally {
        calls.delete(id);
        if (picker === id) picker = null;
        emit();
        refresh();
      }
    }
  };
}
