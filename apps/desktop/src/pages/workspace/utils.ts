/* 远程工作区的纯函数：路径、排序、种类、时间、终端文本整理。从旧的 remoteWorkspaceUtils.ts 挑出要用的搬过来。 */
import { extOf } from "../../ui/icons";
import { startOfToday } from "../../shell/model";
import type { RemoteEntry, TermLine, Translate } from "./types";

/** 对方 read_file 一次最多给 256 KiB，超过的文件不去读 */
export const MAX_TEXT_BYTES = 256 * 1024;

/** 对方 runtime.rs 的 TERMINAL_DISABLED_MESSAGE：对方没有允许远程终端 */
export const TERMINAL_DISABLED = "目标电脑未允许远程终端";

export function errText(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

export function childPath(directory: string, name: string): string {
  return directory === "." ? name : `${directory.replace(/\/$/, "")}/${name}`;
}

/** 选中的文件是不是这一项本身，或者在这个文件夹里面 */
export function entryContainsFile(
  entry: { path: string; is_directory: boolean } | null,
  filePath: string | null
): boolean {
  if (!entry || !filePath) return false;
  return filePath === entry.path ||
    (entry.is_directory && filePath.startsWith(`${entry.path.replace(/\/$/, "")}/`));
}

/** 位置栏：根以下每一级的名字和路径 */
export function segmentsOf(path: string): Array<{ name: string; path: string }> {
  const parts = path.replace(/\\/g, "/").split("/").filter((part) => part && part !== ".");
  return parts.map((name, index) => ({ name, path: parts.slice(0, index + 1).join("/") }));
}

/** 文件夹在前，再按名字排 */
export function sortEntries(entries: RemoteEntry[]): RemoteEntry[] {
  return entries.slice().sort((left, right) => {
    if (left.is_directory !== right.is_directory) return left.is_directory ? -1 : 1;
    return left.name.localeCompare(right.name);
  });
}

export const isPlainFile = (entry: RemoteEntry) => !entry.is_directory && !entry.is_symlink && entry.is_file !== false;

/** 名字不能为空、不能是 . 或 ..，也不能带路径分隔符 */
export function validName(name: string): boolean {
  return Boolean(name) && name !== "." && name !== ".." && !/[\\/]/.test(name);
}

const KINDS: Record<string, string> = {
  PDF: "PDF 文稿",
  MD: "Markdown 文稿",
  TXT: "纯文本",
  LOG: "纯文本",
  PNG: "PNG 图像",
  JPG: "JPEG 图像",
  JPEG: "JPEG 图像",
  GIF: "GIF 图像",
  SVG: "SVG 图像",
  ZIP: "ZIP 压缩包",
  MOV: "QuickTime 影片",
  MP4: "MPEG-4 影片",
  FIG: "Figma 文件",
  JSON: "JSON 文本"
};

/** 「种类」一栏：照原型的写法，认识的扩展名给中文名，其余写成「XXX 文件」 */
export function kindOf(entry: RemoteEntry, t: Translate): string {
  if (entry.is_directory) return t("文件夹");
  if (entry.is_symlink) return t("符号链接");
  if (!/\.[a-z0-9]+$/i.test(entry.name)) return t("文件");
  const ext = extOf(entry.name);
  return KINDS[ext] ? t(KINDS[ext]) : t("{ext} 文件", { ext });
}

const WEEK = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

/** 「修改时间」一栏：今天 10:12、昨天 18:40、周一 14:03，再早写日期 */
export function stamp(ms: number | null, t: Translate, now = Date.now()): string {
  if (!ms) return "—";
  const d = new Date(ms);
  const time = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  const today = startOfToday(now);
  if (ms >= today) return t("今天 {time}", { time });
  if (ms >= today - 86400000) return t("昨天 {time}", { time });
  if (ms >= today - 6 * 86400000) return `${t(WEEK[d.getDay()])} ${time}`;
  if (d.getFullYear() === new Date(now).getFullYear()) return t("{m}月{d}日", { m: d.getMonth() + 1, d: d.getDate() });
  return t("{y}年{m}月{d}日", { y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate() });
}

/** shell 程序名：/bin/zsh → zsh，powershell.exe → powershell */
export function shellName(label: string | undefined): string {
  if (!label) return "shell";
  const base = label.split(/[\\/]/).pop() ?? label;
  return base.replace(/\.exe$/i, "") || "shell";
}

/** 命令前面的提示符：zsh 用 %，PowerShell 用 PS 目录>，其余用 $ */
export function promptFor(label: string | undefined, root: string): string {
  const name = shellName(label).toLowerCase();
  if (name.includes("powershell") || name === "pwsh") return `PS ${root}>`;
  return `${root} ${name === "zsh" || name === "shell" ? "%" : "$"}`;
}

/** 终端按纯文本显示：去掉颜色等控制序列和回车 */
export function cleanOutput(text: string): string {
  return text
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, "")
    .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "")
    .replace(/\x1b[@-_]/g, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "");
}

/** 终端最多留这么多字，再多就从最早的行开始丢 */
const MAX_TERM_CHARS = 60000;

/** 加一段终端文本：连续的输出并成一段，超长时丢掉最早的 */
export function appendLine(lines: TermLine[], next: TermLine): TermLine[] {
  const last = lines[lines.length - 1];
  const merged = next.t === "out" && last?.t === "out"
    ? [...lines.slice(0, -1), { ...last, s: last.s + next.s }]
    : [...lines, next];
  let total = merged.reduce((sum, line) => sum + line.s.length, 0);
  let start = 0;
  while (total > MAX_TERM_CHARS && start < merged.length - 1) {
    total -= merged[start].s.length;
    start += 1;
  }
  const kept = merged.slice(start);
  if (total > MAX_TERM_CHARS) {
    const only = kept[0];
    return [{ ...only, s: only.s.slice(-MAX_TERM_CHARS) }];
  }
  return kept;
}
