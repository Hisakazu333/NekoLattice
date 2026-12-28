import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const repoRoot = new URL("../../../../", import.meta.url);
export const sampleCli = fileURLToPath(new URL("docs/examples/generic-adapter/generic-adapter.mjs", repoRoot));

export function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

export function readFileMaybe(path) {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}
