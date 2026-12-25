//! 本机作为被控端的远程工作区设置：总开关、共享文件夹、远程终端。
//! 只做桥接：持久化设置后交给 `remote_access::RemoteAccessHost` 启停监听。

use super::*;
use crate::remote_access::{RemoteAccessHostStatus, RemoteFileSystem};
use nekolattice_core::RemoteAccessHostConfig;
use nekolattice_service::workspace::{sandbox, Decision};
use nekolattice_storage::workspace::journal::Audit;
static UPDATE: Mutex<()> = Mutex::new(());

#[tauri::command(async)]
pub fn get_remote_access_host_status(
    state: State<'_, AppState>,
) -> Result<RemoteAccessHostStatus, String> {
    current_remote_access_host_status(&state)
}

#[tauri::command(async)]
pub fn set_remote_access_enabled(
    state: State<'_, AppState>,
    enabled: bool,
) -> Result<RemoteAccessHostStatus, String> {
    update_remote_access_config(&state, |config| {
        config.set_enabled(enabled);
        Ok(())
    })
}

/// 共享文件夹只能由本机用户用系统文件夹选择器挑选；取消选择时保持原设置。
#[tauri::command(async)]
pub fn select_remote_access_shared_root(
    state: State<'_, AppState>,
    title: Option<String>,
) -> Result<RemoteAccessHostStatus, String> {
    // 选择窗口从现在共享的文件夹打开；还没选过就用系统默认位置
    let current = current_remote_access_host_status(&state)?.shared_root;
    let Some(picked) = choose_paths_from(
        PathDialogKind::SharedFolder,
        title.as_deref(),
        current.as_deref().map(Path::new),
    )?
    .into_iter()
    .next() else {
        return current_remote_access_host_status(&state);
    };
    let candidate = RemoteFileSystem::open(&picked)?;
    candidate.check_private_dir(&crate::device_identity::app_config_dir()?)?;
    let shared_root = candidate.root_path();
    update_remote_access_config(&state, |config| {
        replace_root(config, current.as_deref(), Some(shared_root))
    })
}

#[tauri::command(async)]
pub fn clear_remote_access_shared_root(
    state: State<'_, AppState>,
    expected_root: String,
) -> Result<RemoteAccessHostStatus, String> {
    update_remote_access_config(&state, |config| {
        replace_root(config, Some(&expected_root), None)
    })
}

const STALE_SHARE: &str = "共享状态已改变，请重新确认";

fn replace_root(
    config: &mut RemoteAccessHostConfig,
    expected: Option<&str>,
    next: Option<String>,
) -> Result<(), String> {
    if !config.enabled || config.shared_root.as_deref() != expected {
        return Err(STALE_SHARE.into());
    }
    if config.shared_root != next {
        config.terminal_enabled = false;
        config.shared_root = next;
    }
    Ok(())
}

#[tauri::command(async)]
pub fn set_remote_access_terminal_enabled(
    state: State<'_, AppState>,
    enabled: bool,
    expected_root: Option<String>,
) -> Result<RemoteAccessHostStatus, String> {
    if enabled && !sandbox::available() {
        return Err(sandbox::UNAVAILABLE.into());
    }
    update_remote_access_config(&state, |config| {
        if enabled {
            let status = state.remote_access_host.status(config);
            if !status.listening || status.error.is_some() || status.shared_root_label.is_none() {
                return Err(STALE_SHARE.into());
            }
        }
        update_terminal(config, enabled, expected_root.as_deref())
    })
}

fn update_terminal(
    config: &mut RemoteAccessHostConfig,
    enabled: bool,
    expected: Option<&str>,
) -> Result<(), String> {
    if enabled
        && (!config.enabled || expected.is_none() || config.shared_root.as_deref() != expected)
    {
        return Err(STALE_SHARE.into());
    }
    config.terminal_enabled = enabled;
    Ok(())
}

/// 按当前配置启停被控端监听。启动时与每次修改设置后调用。
pub(crate) fn apply_remote_access_host_config(state: &AppState) -> RemoteAccessHostStatus {
    let config = state
        .config
        .lock()
        .map(|config| config.remote_access.clone())
        .unwrap_or_default();
    state
        .remote_access_host
        .apply(&config, &state.device_identity, &state.trusted_devices)
}

fn current_remote_access_host_status(state: &AppState) -> Result<RemoteAccessHostStatus, String> {
    let config = state
        .config
        .lock()
        .map_err(|error| error.to_string())?
        .remote_access
        .clone();
    Ok(state.remote_access_host.status(&config))
}

fn update_remote_access_config(
    state: &AppState,
    update: impl FnOnce(&mut RemoteAccessHostConfig) -> Result<(), String>,
) -> Result<RemoteAccessHostStatus, String> {
    // Persist and apply one edit before the next one can change its runtime state.
    // The native picker completes before acquiring this guard.
    let _update = UPDATE.lock().map_err(|error| error.to_string())?;
    let mut save_failed = false;
    {
        let mut config = state.config.lock().map_err(|error| error.to_string())?;
        let mut next_config = config.clone();
        update(&mut next_config.remote_access)?;
        if next_config.remote_access != config.remote_access {
            if let Err(error) = save_app_config(&next_config) {
                if !config.remote_access.enabled {
                    return Err(error);
                }
                // Failure to persist a stop or a narrower folder must not
                // leave the old listener and active terminals running.
                config.remote_access.set_enabled(false);
                save_failed = true;
            } else {
                *config = next_config;
            }
        }
    }
    let applied = apply_remote_access_host_config(state);
    if save_failed {
        return Err("设置未能保存，已停止本次共享。重启后请检查共享设置".into());
    }
    Ok(applied)
}

#[tauri::command(async)]
pub fn remote_access_manage(
    state: State<'_, AppState>,
    decision: Decision,
    title: Option<String>,
) -> Result<RemoteAccessHostStatus, String> {
    // Docker may have stopped since the switch was enabled. Probe before
    // taking the settings lock. The PTY also checks the live container.
    if matches!(decision, Decision::ApproveTerminal { .. }) && !sandbox::available() {
        return Err(sandbox::UNAVAILABLE.into());
    }
    let picked = if matches!(
        decision,
        Decision::Grant {
            pick_subfolder: true,
            ..
        }
    ) {
        let current = current_remote_access_host_status(&state)?
            .shared_root
            .ok_or(STALE_SHARE)?;
        let Some(path) = choose_paths_from(
            PathDialogKind::SharedFolder,
            title.as_deref(),
            Some(Path::new(&current)),
        )?
        .into_iter()
        .next() else {
            return current_remote_access_host_status(&state);
        };
        Some(path)
    } else {
        None
    };
    let _update = UPDATE.lock().map_err(|e| e.to_string())?;
    if matches!(
        decision,
        Decision::Grant { .. } | Decision::ApproveTerminal { .. }
    ) {
        let host = current_remote_access_host_status(&state)?;
        if !host.enabled || !host.listening || host.error.is_some() {
            return Err(STALE_SHARE.into());
        }
    }
    {
        let records = state.trusted_devices.lock().map_err(|e| e.to_string())?;
        state
            .remote_access_host
            .decide(decision, &records, picked.as_deref().map(Path::new))?;
    }
    current_remote_access_host_status(&state)
}

#[tauri::command(async)]
pub fn remote_access_audit(state: State<'_, AppState>) -> Result<Vec<Audit>, String> {
    state.remote_access_host.audit()
}

#[derive(serde::Serialize)]
pub struct IsolationStatus {
    available: bool,
    image: &'static str,
}

#[tauri::command(async)]
pub fn remote_access_isolation() -> IsolationStatus {
    IsolationStatus {
        available: sandbox::available(),
        image: sandbox::IMAGE,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn terminal_consent_is_bound_to_the_sharing_state_shown_in_settings() {
        let mut config = RemoteAccessHostConfig::default();
        assert!(update_terminal(&mut config, true, None).is_err());
        config.set_enabled(true);
        assert!(update_terminal(&mut config, true, None).is_err());
        replace_root(&mut config, None, Some("one".into())).unwrap();
        update_terminal(&mut config, true, Some("one")).unwrap();
        replace_root(&mut config, Some("one"), Some("one".into())).unwrap();
        assert!(config.terminal_enabled);
        replace_root(&mut config, Some("one"), Some("two".into())).unwrap();
        assert!(!config.terminal_enabled);
        assert!(replace_root(&mut config, Some("one"), None).is_err());
        assert!(update_terminal(&mut config, true, Some("one")).is_err());
        assert_eq!(config.shared_root.as_deref(), Some("two"));
        update_terminal(&mut config, true, Some("two")).unwrap();
        replace_root(&mut config, Some("two"), None).unwrap();
        assert!(!config.terminal_enabled);
        config.set_enabled(false);
        assert!(replace_root(&mut config, None, Some("three".into())).is_err());
        update_terminal(&mut config, false, None).unwrap();
    }
}
