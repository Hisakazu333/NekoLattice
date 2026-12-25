import { useEffect, useState } from "react";

/** Derive from the clock instead of decrementing. macOS can suspend timers
 * while the app is in the menu bar. Don't tick undated or expired grants. */
export function useDeadline(end?: number | null) {
  const [, render] = useState(0);
  useEffect(() => {
    if (end == null) return;
    if (end <= Date.now()) { render(i => i + 1); return; }
    let timer = 0;
    const wake = () => {
      window.clearTimeout(timer);
      render(i => i + 1);
      const left = end - Date.now();
      if (left > 0) timer = window.setTimeout(wake, Math.min(1000, left));
    };
    timer = window.setTimeout(wake, Math.min(1000, Math.max(0, end - Date.now())));
    document.addEventListener("visibilitychange", wake);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [end]);
  const now = Date.now();
  return { now, expired: end != null && end <= now };
}

/** Only re-render a full editor at the cutoff, not once per second. */
export function useExpired(end?: number | null) {
  const [, render] = useState(0);
  useEffect(() => {
    if (end == null) return;
    if (end <= Date.now()) { render(i => i + 1); return; }
    let timer = 0;
    const check = () => {
      window.clearTimeout(timer);
      const delay = end - Date.now();
      if (delay > 0) timer = window.setTimeout(check, Math.min(delay, 86_400_000));
      else render(i => i + 1);
    };
    check();
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [end]);
  return end != null && end <= Date.now();
}
