/** The wire value includes a hash algorithm, which is not part of the digest.
 * Never normalize the value used to compare identities or copy to the clipboard. */
export function fingerprintDisplay(raw: string) {
  const digest = /^(?:sha256:)?([a-f\d]{64})$/i.exec(raw)?.[1];
  if (!digest) return { algorithm: "", blocks: [raw], summary: raw };
  const hex = digest.toUpperCase();
  const blocks: string[] = [];
  for (let i = 0; i < hex.length; i += 16) {
    blocks.push(hex.slice(i, i + 16).match(/.{4}/g)!.join(" "));
  }
  return { algorithm: "SHA-256", blocks, summary: hex.slice(0, 4) + "…" + hex.slice(-4) };
}
