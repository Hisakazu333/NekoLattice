function integerInRange(input: string, min: number, max: number) {
  const text = input.trim();
  if (!/^\d+$/.test(text)) return null;
  const n = Number(text);
  return Number.isSafeInteger(n) && n >= min && n <= max ? n : null;
}

export function parseReceivePortValue(input: string) {
  return integerInRange(input, 1, 65535);
}

export function parseSendLimit(input: string) {
  return integerInRange(input, 0, 1_000_000);
}
