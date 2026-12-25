import type { RemoteDirectory, RemoteTextFile } from "./types";

/** Check the remote copy for the comparison UI. The host validates the base SHA-256 again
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
    const slash = original.path.lastIndexOf("/");
    const parent = slash === -1 ? "." : original.path.slice(0, slash);
    if (directory.path !== parent) throw new Error("文件路径已变，请重新打开");
    if (!directory.truncated && !directory.entries.some(entry => entry.path === original.path)) {
      if (reviewed) throw new Error("文件路径已变，请重新打开");
      return null;
    }
  }
  const current = await read();
  const expected = reviewed ?? original;
  if (current.path !== original.path || expected.path !== original.path) throw new Error("文件路径已变，请重新打开");
  return expected.content === current.content ? null : current;
}
