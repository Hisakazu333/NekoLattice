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

/** Suggest a name in this directory only. The target still enforces create-new
 * so a concurrent save or a truncated listing can never replace another file. */
export function copyFileName(path: string, entries: ReadonlyArray<{ name: string }>): string {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : "";
  const names = new Set(entries.map(e => e.name.normalize().toLowerCase()));
  let suffix = 2;
  while (names.has(`${stem} (${suffix})${ext}`.normalize().toLowerCase())) suffix++;
  return `${stem} (${suffix})${ext}`;
}
