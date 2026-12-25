import type { RemoteDirectory, RemoteTextFile } from "./types";

/** The current protocol has no conditional write. Check the remote copy immediately
 * before writing. If it changed, let the user compare and explicitly choose a version. */
export async function checkRemoteCopy(
  original: RemoteTextFile,
  wasMissing: boolean,
  list: () => Promise<RemoteDirectory>,
  read: () => Promise<RemoteTextFile>,
  reviewed?: RemoteTextFile
): Promise<RemoteTextFile | null> {
  if (wasMissing) {
    const directory = await list();
    if (!directory.truncated && !directory.entries.some(entry => entry.path === original.path)) return null;
  }
  const current = await read();
  const expected = reviewed ?? original;
  if (current.path !== original.path || expected.path !== original.path) throw new Error("文件路径已变，请重新打开");
  return expected.content === current.content ? null : current;
}
