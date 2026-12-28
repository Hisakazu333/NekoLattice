/**
 * 应用内更新检查：读 GitHub Releases 最新 tag，和宿主报告的真实版本比较。
 * 只提示、不自动下载（自动更新要签名密钥和 Tauri updater，还没有接）。
 * 检查会访问 api.github.com（GitHub 能看到 IP），所以「启动时自动检查」可以在「关于」里关掉。
 * 这里只放不依赖宿主的纯逻辑；读宿主版本号在 context/updates.ts。
 */
export interface UpdateInfo {
  tagName: string;
  url: string;
}

const RELEASES_API = "https://api.github.com/repos/Hisakazu333/NekoLattice/releases/latest";
export const RELEASES_PAGE = "https://github.com/Hisakazu333/NekoLattice/releases/latest";
export const PROJECT_URL = "https://github.com/Hisakazu333/NekoLattice";
const AUTO_CHECK_KEY = "nekolattice.autoUpdateCheck";

export function autoUpdateCheckEnabled(): boolean {
  try {
    return window.localStorage.getItem(AUTO_CHECK_KEY) !== "off";
  } catch {
    return true;
  }
}

export function setAutoUpdateCheck(enabled: boolean) {
  try {
    window.localStorage.setItem(AUTO_CHECK_KEY, enabled ? "on" : "off");
  } catch {
    // 存不下就只在本次生效
  }
}

/** 语义比较：v0.1.10 > v0.1.9 */
export function isNewerVersion(candidate: string, current: string): boolean {
  const parse = (v: string) =>
    v
      .replace(/^v/, "")
      .split(".")
      .map((part) => Number.parseInt(part, 10) || 0);
  const [cMajor, cMinor, cPatch] = parse(candidate);
  const [mMajor, mMinor, mPatch] = parse(current);
  if (cMajor !== mMajor) return cMajor > mMajor;
  if (cMinor !== mMinor) return cMinor > mMinor;
  return cPatch > mPatch;
}

export async function checkForUpdate(current: string): Promise<UpdateInfo | null> {
  const response = await fetch(RELEASES_API, {
    headers: { Accept: "application/vnd.github+json" },
  });
  if (!response.ok) {
    throw new Error(`更新检查失败：HTTP ${response.status}`);
  }
  const release = (await response.json()) as {
    tag_name?: string;
    draft?: boolean;
    prerelease?: boolean;
  };
  const tagName = release.tag_name ?? "";
  if (release.draft || release.prerelease) return null;
  if (typeof tagName !== "string" || tagName.length > 64 || !/^v?\d+\.\d+\.\d+$/.test(tagName)) {
    throw new Error("版本标签无效");
  }
  if (!isNewerVersion(tagName, current)) return null;
  return {
    tagName,
    url: `${PROJECT_URL}/releases/tag/${tagName}`,
  };
}
