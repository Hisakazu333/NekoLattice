// Injected only by the offline browser tests. No native dialogs, disk I/O or peer connections.
(() => {
  const now = Date.now();
  const device = {
    id: "studio", name: "Studio", platform: "macos", host: "192.0.2.20", port: 45821,
    trust_state: "Trusted", public_key: "test", public_key_fingerprint: "1234567890abcdef".repeat(4)
  };
  const peer = { ...device, device_id: device.id, device_name: device.name, paired_at_ms: now - 360000, last_seen_at_ms: now };
  const self = { device_id: "this", device_name: "MacBook", platform: "macos", public_key_fingerprint: "abcd".repeat(16) };
  const dir = "/Example/Inbox";
  const session = { bind_addr: "0.0.0.0:45821", receive_dir: dir, connection_code: "192.0.2.10:45821" };
  const transfers = ["项目说明.pdf", "封面.png", "插图.zip"].map((name, i) => ({
    id: "record-" + i, root_name: name, peer_device_id: device.id, peer_name: device.name,
    target_host: device.host, source_paths: i === 1 ? [] : ["/Example/" + name],
    received_paths: i === 1 ? [dir + "/" + name] : [], direction: i === 1 ? "receive" : "send",
    status: i === 2 ? "failed" : "completed", file_count: 1, total_bytes: (i + 1) * 1048576,
    transferred_bytes: i === 2 ? 0 : (i + 1) * 1048576, progress: i === 2 ? 0 : 1,
    receive_dir: i === 1 ? dir : null, error_message: i === 2 ? "连接中断" : null,
    security_mode: "authenticated_encrypted_session", created_at_ms: now - (i + 2) * 1000, updated_at_ms: now - (i + 1) * 1000
  }));
  const live = {
    receive_session: session, receive_report: null, receive_status: "等待接收中",
    pending_receive_offer: null, pending_pairing_request: null, transfer_status: null,
    send_transfer_status: null, receive_transfer_status: null,
    discovery_status: { phase: "running", advertised: true, lan_ip: "192.0.2.10", port: 45821, device_count: 1 }
  };
  const data = {
    get_app_snapshot: { device_identity: self, device_name: self.device_name, receive_dir: dir, default_receive_dir: dir,
      receive_dir_is_default: true, receive_dir_ready: true, receive_port: 45821, receive_policy: "always_ask", send_limit_kbps: 0,
      history_limit: 80, organize_receive_by_device: false, iroh_receive_mode: "off", discovery_enabled: true },
    get_desktop_realtime_snapshot: live, start_receive_once: session, list_transfers: transfers,
    list_trusted_devices: [peer], list_nearby_devices: [device], workspace_copy_tasks: [],
    get_receive_port_diagnostics: { phase: "listening", listening: true, bind_addr: session.bind_addr,
      advertised_host: "192.0.2.10", port: 45821, lan_ips: ["192.0.2.10"], checks: [] },
    get_remote_access_host_status: { enabled: false, listening: false, port: 45822,
      terminal_enabled: false, active_terminals: 0, pending: [], grants: [], sessions: [], audit_count: 0 },
    remote_access_get_workspace: { kind: "granted", grant_id: "1", root_label: "作品", current_path: ".",
      level: "read", lifetime: "session", terminal_enabled: false, expires_at_ms: null },
    list_staged_bundles: [], prune_staged_bundles: [], get_launch_at_login: false,
    get_local_bridge_runtime_status: { active: true, bind_host: "127.0.0.1", port: 45921 },
    list_local_bridge_authorizations: { authorizations: [], pruned_count: 0 },
    list_local_bridge_pending_actions: { actions: [] }, list_local_bridge_pending_action_results: { results: [] },
    select_send_files: ["/Example/提案.pdf"], select_send_folders: ["/Example/素材"],
    select_manual_bundle_source_dir: "/Example/文档",
    stage_text_snippet: "/Example/备注.txt", send_paths_to_device: { file_count: 1 },
    send_paths_to_code: { file_count: 3 }, validate_connection_code: null, open_path: null, open_transfer_location: null,
    "plugin:app|version": "0.2.0", "plugin:event|listen": 1, "plugin:event|unlisten": null
  };
  const ops = [];
  let seq = 0;
  const handlers = {
    create_manual_bundle: ({ request }) => ({
      ...request, file_count: 1, staging_path: "/Example/" + request.display_name + ".bundle"
    }),
    clear_transfer_history: ({ transferIds }) => {
      data.list_transfers = data.list_transfers.filter(row => !transferIds.includes(row.id));
    },
    set_remote_access_enabled: ({ enabled }) => {
      const host = data.get_remote_access_host_status;
      host.enabled = host.listening = enabled;
      if (!enabled) host.grants = [];
      return structuredClone(host);
    }
  };
  window.fixture = { ops, data, handlers, unhandled: [] };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
    transformCallback: () => ++seq, unregisterCallback() {}, convertFileSrc: () => "",
    async invoke(cmd, args) {
      if (/^(send_paths_|select_|open_|create_manual_bundle|stage_text_snippet|set_|clear_)/.test(cmd)) ops.push([cmd,args]);
      if (handlers[cmd]) return handlers[cmd](args);
      if (cmd === "create_transfer_plan") {
        return { file_count: args.paths.length, total_bytes: args.paths.length * 1048576, items: [], files: [] };
      }
      if (Object.hasOwn(data, cmd)) return structuredClone(data[cmd]);
      if (!window.fixture.unhandled.includes(cmd)) window.fixture.unhandled.push(cmd);
      return null;
    }
  };
})();
