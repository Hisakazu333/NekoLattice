/** 完整路径，但把用户主目录写成 ~，例如 ~/NekoLattice/Studio */
export function tildePath(path: string): string {
  const unix = (path || "").replace(/\\/g, "/");
  return unix.replace(/^(\/Users\/[^/]+|\/home\/[^/]+|[A-Za-z]:\/Users\/[^/]+)(?=\/|$)/, "~");
}

/** 路径只留最后两级，用户主目录写成 ~，例如 ~/NekoLattice、NekoLattice/Studio */
export function shortDir(path: string): string {
  const parts = tildePath(path).split("/").filter(Boolean);
  return parts.slice(-2).join("/") || path;
}
