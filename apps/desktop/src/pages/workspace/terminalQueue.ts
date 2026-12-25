export type TerminalAction = { input: string } | { cols: number; rows: number };

const FRAME_LIMIT = 64 * 1024;
const encoder = new TextEncoder();

/** One queue per approved PTY. Never send an old keystroke to a new session.
 * While a round trip is in flight, batch consecutive input and collapse
 * consecutive resizes. A resize must always stay on its side of an input. */
export function terminalQueue(
  send: (payload: TerminalAction) => Promise<void>,
  onError: (error: unknown) => void
) {
  const pending: { action: TerminalAction; size: number }[] = [];
  let buffered = 0;
  let active = false;
  let closed = false;
  function close() {
    closed = true;
    buffered = 0;
    pending.length = 0;
  }

  function fail(error: unknown) {
    if (closed) return;
    close();
    onError(error);
  }

  async function drain() {
    active = true;
    try {
      while (!closed && pending.length) {
        const { action, size } = pending.shift()!;
        buffered -= size;
        await send(action);
      }
    } catch (cause) {
      fail(cause);
    } finally {
      active = false;
    }
  }

  function push(action: TerminalAction) {
    if (closed) return;
    const tail = pending.at(-1);
    if ("input" in action) {
      const size = encoder.encode(action.input).length;
      if (!size) return;
      if (size > FRAME_LIMIT) return fail(new Error("终端输入超过 64 KiB"));
      if (buffered + size > 2 * FRAME_LIMIT) return fail(new Error("终端暂时无法接收输入"));
      buffered += size;
      if (tail && "input" in tail.action && tail.size + size <= FRAME_LIMIT) {
        tail.action = { input: tail.action.input + action.input };
        tail.size += size;
      } else pending.push({ action, size });
    } else if (tail && "cols" in tail.action) {
      tail.action = action;
    } else pending.push({ action, size: 0 });
    if (pending.length > 256) return fail(new Error("终端暂时无法接收输入"));
    if (!active) void drain();
  }

  return { close, push };
}
