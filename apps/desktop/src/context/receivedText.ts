import type { TransferDto } from "../types";

export function isOk(status: string): boolean {
  return status === "succeeded" || status === "done" || status === "completed";
}

export function isTextSnippet(item: TransferDto): boolean {
  return item.direction === "receive" && isOk(item.status)
    && item.file_count === 1 && item.received_paths.length === 1
    && /\.txt$/i.test(item.received_paths[0]) && item.total_bytes <= 2 * 1024 * 1024;
}

/** null 表示尚未读到历史。第一份成功快照只建基线，关闭时仍跟踪进度，不回放。 */
export function createSnippetObserver() {
  let seen: Set<string> | null = null;
  let revision = 0;

  function observe(rows: TransferDto[] | null, enabled: boolean) {
    if (!enabled) revision++;
    if (rows === null) return null;
    const snippets = rows.filter(isTextSnippet);
    const previous = seen;
    seen = new Set(snippets.map(item => item.id));
    if (!enabled || !previous) return null;
    const target = snippets.filter(item => !previous.has(item.id))
      .sort((a, b) => b.updated_at_ms - a.updated_at_ms)[0];
    if (!target) return null;
    const request = ++revision;
    return { target, current: () => request === revision && !!seen?.has(target.id) };
  }
  return { observe, cancel: () => { revision++; } };
}
