import type { DeviceDto, TrustedDeviceDto } from "../types";

/** Discovery and the trusted list are refreshed independently. Never join on ID alone. */
export function sameIdentity(seen: DeviceDto, trusted: TrustedDeviceDto): boolean {
  return seen.id === trusted.device_id
    && !!seen.public_key && seen.public_key === trusted.public_key
    && !!seen.public_key_fingerprint && seen.public_key_fingerprint === trusted.public_key_fingerprint;
}

export function matchesTrustedDevice(seen: DeviceDto, trusted: TrustedDeviceDto): boolean {
  return seen.trust_state === "Trusted" && sameIdentity(seen, trusted);
}
