import type { Permissions } from "./workspaceAccess";

export interface HostShare extends Permissions {
  enabled: boolean;
  listening: boolean;
  port: number;
  shared_root: string | null;
  shared_root_label: string | null;
  terminal_enabled: boolean;
  active_terminals: number;
  error: string | null;
}

export type HostShareCommand =
  | "remote_access_manage"
  | "set_remote_access_enabled"
  | "select_remote_access_shared_root"
  | "clear_remote_access_shared_root"
  | "set_remote_access_terminal_enabled";


export function availableFolder(host: HostShare | null) {
  return host?.enabled && host.listening && !host.error && host.shared_root && host.shared_root_label
    ? host.shared_root_label : null;
}

interface State {
  host: HostShare | null;
  failed: boolean;
  busy: boolean;
}

/** Focus and timer reads can finish after a picker or a change of permissions. */
export function createHostShareState() {
  let state: State = { host: null, failed: false, busy: false };
  const listeners = new Set<() => void>();
  let version = 0;
  let reading = false;
  const publish = (next: State) => {
    state = next;
    listeners.forEach(listener => listener());
  };
  return {
    get: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    async refresh(read: () => Promise<HostShare>) {
      if (reading || state.busy) return;
      reading = true;
      const start = version;
      try {
        const host = await read();
        if (start === version && (state.failed || JSON.stringify(host) !== JSON.stringify(state.host))) {
          publish({ host, failed: false, busy: false });
        }
      } catch {
        if (start === version) publish({ host: null, failed: true, busy: false });
      } finally {
        reading = false;
      }
    },
    async change(write: () => Promise<HostShare>) {
      // A second toggle while a native picker is open must not queue a later edit.
      if (state.busy) return null;
      version++;
      publish({ ...state, busy: true });
      try {
        const host = await write();
        publish({ host, failed: false, busy: false });
        return host;
      } finally {
        if (state.busy) publish({ ...state, busy: false });
      }
    }
  };
}
