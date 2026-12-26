import type { DeviceDto, TrustedDeviceDto } from "../types";
import type { SendOutcome } from "./send";
import { matchesTrustedDevice } from "../shell/peerIdentity.ts";

export type Destination =
  | { kind: "device"; device: Pick<DeviceDto, "id" | "name" | "public_key_fingerprint"> }
  | { kind: "code"; code: string; onStart?: () => void };

export type Recipient =
  | { kind: "device"; device: DeviceDto; pairedAt: number }
  | { kind: "saved"; trusted: TrustedDeviceDto }
  | { kind: "code"; code: string; notify?: (state: SendOutcome | "going") => void }
  | null;

export interface BundleFields {
  folder: string;
  name: string;
  type: string;
  sourceApp: string;
}

export interface SendDraft {
  paths: string[];
  text: string;
  recipient: Recipient;
  /** The inactive tab holds only a selection. Never dispatch to it implicitly. */
  alternate: Recipient;
  bundle: BundleFields | null;
  bundleNames: Record<string, string>;
}

export type DraftSeed = Partial<SendDraft>;

export const emptyBundle = (): BundleFields => ({
  folder: "", name: "", type: "workspace", sourceApp: "NekoLattice"
});

export function newDraft(seed: DraftSeed = {}): SendDraft {
  return { text: "", recipient: null, alternate: null, bundle: null, bundleNames: {}, ...seed, paths: [...new Set(seed.paths)] };
}

export function hasDraft(draft: SendDraft) {
  return !!(draft.paths.length || draft.text || draft.bundle
    || [draft.recipient, draft.alternate].some(target => target?.kind === "code" && target.code));
}

export function switchTarget(draft: SendDraft, way: "near" | "code") {
  const { recipient, alternate } = draft;
  if ((recipient?.kind === "code") === (way === "code")) return { recipient, alternate };
  const selected: Recipient = way === "code"
    ? alternate?.kind === "code" ? alternate : { kind: "code", code: "" }
    : alternate?.kind === "code" ? null : alternate;
  return { recipient: selected, alternate: recipient };
}

/** Capture the pairing that was displayed, not just a reusable device ID. */
export function pinRecipient(device: DeviceDto, trusted: TrustedDeviceDto[]): Recipient {
  const match = trusted.find(row => matchesTrustedDevice(device, row));
  return match ? { kind: "device", device, pairedAt: match.paired_at_ms } : null;
}

/** A missing discovery announcement is distinct from a conflicting one. Never fall back on a conflict. */
export function canTrySaved(trusted: TrustedDeviceDto | null, nearby: DeviceDto[]): trusted is TrustedDeviceDto {
  return !!trusted?.public_key && !!trusted.public_key_fingerprint && !!trusted.host.trim()
    && trusted.port > 0 && trusted.port <= 65535 && !nearby.some(item => item.id === trusted.device_id);
}

export function resolveRecipient(
  choice: Recipient, trusted: TrustedDeviceDto[], nearby: DeviceDto[], validatedCode: string | null
): Destination | null {
  if (!choice) return null;
  if (choice.kind === "code") {
    // Keep even an invalid / pending code separate from every paired device.
    return validatedCode && validatedCode === choice.code && validatedCode.trim()
      ? { kind: "code", code: validatedCode.trim(), onStart: () => choice.notify?.("going") } : null;
  }
  if (choice.kind === "saved") {
    const saved = choice.trusted;
    const row = trusted.find(item => item.device_id === saved.device_id);
    if (!row || row.paired_at_ms !== saved.paired_at_ms || row.public_key !== saved.public_key ||
        row.public_key_fingerprint !== saved.public_key_fingerprint) return null;
    const seen = nearby.find(item => item.id === row.device_id);
    if (seen) return matchesTrustedDevice(seen, row) ? { kind: "device", device: seen } : null;
    if (!canTrySaved(row, nearby) || saved.host !== row.host || saved.port !== row.port) return null;
    return { kind: "device", device: {
      id: row.device_id, name: row.alias?.trim() || row.device_name, public_key_fingerprint: row.public_key_fingerprint
    } };
  }
  const binding = trusted.find(row => row.paired_at_ms === choice.pairedAt && matchesTrustedDevice(choice.device, row));
  const live = binding && nearby.find(row => matchesTrustedDevice(row, binding));
  return live ? { kind: "device", device: live } : null;
}

type Batch = Pick<SendDraft, "paths" | "text">;

/** Bundle import looks for bundle.json at the received root. A multi-root transfer would
 * turn the bundle into an ordinary subfolder. Keep notes and ordinary attachments together. */
export function draftBatches(draft: SendDraft): Batch[] {
  const normal = draft.paths.filter(path => !draft.bundleNames[path]);
  const bundles = draft.paths.filter(path => draft.bundleNames[path]).map(path => ({ paths: [path], text: "" }));
  return normal.length || draft.text.trim() ? [{ paths: normal, text: draft.text }, ...bundles] : bundles;
}

export async function deliverDraft(draft: SendDraft, send: (item: Batch) => Promise<SendOutcome>) {
  const batches = draftBatches(draft);
  let result: SendOutcome = "succeeded";
  for (const [index, batch] of batches.entries()) {
    const outcome = await send(batch);
    if (outcome === "failed" || outcome === "cancelled") {
      // Do not repeat a delivered or queued item when the user retries the unsent remainder.
      const paths = batches.slice(index).flatMap(item => item.paths);
      const bundleNames = Object.fromEntries(paths.filter(path => draft.bundleNames[path])
        .map(path => [path, draft.bundleNames[path]]));
      const remaining = { ...draft, paths, text: batch.text, bundleNames };
      return { outcome, remaining };
    }
    if (outcome === "queued") result = "queued";
  }
  return { outcome: result, remaining: null };
}

export const TEXT_LIMIT = 2 * 1024 * 1024;
export const textBytes = (text: string) => new TextEncoder().encode(text).byteLength;

export async function collectPayload(paths: string[], text: string, stage: (text: string) => Promise<string>) {
  if (!text.trim()) return paths;
  if (textBytes(text) > TEXT_LIMIT) throw new Error("文本超过 2 MB 上限，请改用文件发送");
  return [...new Set([await stage(text), ...paths])];
}
