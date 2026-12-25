import type { LocalBridgeAuthorizationDto, LocalBridgePermissionScope } from "../../types";

export function clientKey(client: Pick<LocalBridgeAuthorizationDto, "client_id" | "app_kind">): string {
  return JSON.stringify([client.client_id, client.app_kind]);
}

export interface ClientGrant extends LocalBridgeAuthorizationDto {
  expireByScope: Map<LocalBridgePermissionScope, number | null>;
}

/** Independent requests from the same app may grant different permissions
 * with different lifetimes. Display each scope once, until its last grant ends. */
export function activeGrants(rows: LocalBridgeAuthorizationDto[], now = Date.now()): ClientGrant[] {
  const clients = new Map<string, ClientGrant>();
  for (const row of rows) {
    if (row.expires_at_ms !== null && row.expires_at_ms < now) continue;
    const key = clientKey(row);
    let grant = clients.get(key);
    if (!grant) {
      grant = { ...row, scopes: [], expireByScope: new Map() };
      clients.set(key, grant);
    }
    grant.last_used_at_ms = Math.max(grant.last_used_at_ms, row.last_used_at_ms);
    for (const scope of row.scopes) {
      const old = grant.expireByScope.get(scope);
      if (old === undefined) grant.scopes.push(scope);
      const expires = row.expires_at_ms;
      grant.expireByScope.set(scope, old === null || expires === null ? null : Math.max(old ?? 0, expires));
    }
  }
  return [...clients.values()];
}

export function expiresAt(at: number, locale: string): string {
  return new Date(at).toLocaleString(locale, { dateStyle: "short", timeStyle: "short" });
}
