/** Grant expiry is set by the target. Convert once when the reply arrives,
 * never on render or on a background tab waking. */
export function grantDeadline(
  reply: { expires_at_ms?: number | null; server_time_ms?: number | null }, received = Date.now()
): number | null {
  const end = reply.expires_at_ms;
  if (end == null) return null;
  if (!Number.isSafeInteger(end) || end <= 0 || end > 8_640_000_000_000_000) return 0;
  const server = reply.server_time_ms;
  if (server == null) return end;
  if (!Number.isSafeInteger(server) || server <= 0) return 0;
  // The only timed grant has a one-hour lifetime. Do not trust a remote
  // timestamp that would turn into an invalid Date or a multi-year timer.
  const left = end - server;
  return left > 3_600_000 || left <= 0 ? 0 : received + left;
}

export function clockLeft(end: number, now: number) {
  const seconds = Math.ceil(Math.max(0, end - now) / 1000);
  const part = (n: number) => String(n).padStart(2, "0");
  const hours = Math.floor(seconds / 3600);
  const prefix = hours ? part(hours) + ":" : "";
  return prefix + part(Math.floor(seconds / 60) % 60) + ":" + part(seconds % 60);
}
