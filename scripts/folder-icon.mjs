// 由 icons/folder/*.svg 生成 icons/folder/folder.icns。只能在 macOS 上跑（用到 sips 和 iconutil）。
// 用法：node scripts/folder-icon.mjs
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const dir = fileURLToPath(new URL("../apps/desktop/src-tauri/icons/folder/", import.meta.url));
const work = mkdtempSync(join(tmpdir(), "nekolattice-folder-icon-"));
const set = join(work, "folder.iconset");
const sips = (...args) => execFileSync("sips", args, { stdio: "ignore" });

try {
  mkdirSync(set);
  for (const name of ["folder", "folder-small"]) {
    sips("-s", "format", "png", join(dir, `${name}.svg`), "--out", join(work, `${name}.png`));
  }
  for (const points of [16, 32, 128, 256, 512]) {
    // 1024 那张占掉一大半体积，访达用不到，不放
    for (const scale of points === 512 ? [1] : [1, 2]) {
      const pixels = String(points * scale);
      // 访达列表用的小尺寸只留猫脸，细节多了反而糊成一团
      const source = points <= 32 ? "folder-small" : "folder";
      const file = `icon_${points}x${points}${scale === 2 ? "@2x" : ""}.png`;
      sips("-z", pixels, pixels, join(work, `${source}.png`), "--out", join(set, file));
    }
  }
  execFileSync("iconutil", ["-c", "icns", set, "-o", join(dir, "folder.icns")]);
} finally {
  rmSync(work, { recursive: true, force: true });
}
