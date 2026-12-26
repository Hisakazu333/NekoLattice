use super::*;

#[tauri::command(async)]
pub fn get_app_snapshot(state: State<'_, AppState>) -> Result<AppSnapshot, String> {
    // 下面要看一眼磁盘，先把设置抄出来，不占着锁
    let config = state
        .config
        .lock()
        .map_err(|error| error.to_string())?
        .clone();
    let identity = state.device_identity.public_identity();
    let default_dir = default_receive_dir();
    let receive_dir = expand_home_dir(&config.receive_dir);
    Ok(AppSnapshot {
        device_name: config.device_name.clone(),
        receive_dir_is_default: receive_dir == default_dir,
        receive_dir_ready: receive_dir.is_dir(),
        receive_dir: config.receive_dir.clone(),
        default_receive_dir: default_dir.display().to_string(),
        receive_port: config.receive_port,
        receive_policy: receive_policy_label(config.receive_policy).to_string(),
        send_limit_kbps: config.send_limit_kbps,
        history_retention_days: config.history_retention_days,
        history_limit: crate::transfer_history::TRANSFER_HISTORY_LIMIT,
        organize_receive_by_device: config.organize_receive_by_device,
        iroh_receive_mode: config.iroh_receive_mode.as_str().to_string(),
        discovery_enabled: config.discovery_enabled,
        tray_enabled: config.tray_enabled,
        device_identity: device_identity_to_dto(&identity),
    })
}

#[tauri::command(async)]
pub fn set_history_retention(state: State<'_, AppState>, days: u16) -> Result<(), String> {
    let days = match days {
        0 => None,
        30 | 90 => Some(days),
        _ => return Err("不支持的记录保留期".into()),
    };
    let mut config = state.config.lock().map_err(|error| error.to_string())?;
    let mut next = config.clone();
    next.history_retention_days = days;
    save_app_config(&next)?;
    *config = next;
    Ok(())
}

#[tauri::command(async)]
pub fn select_send_files(title: Option<String>) -> Result<Vec<String>, String> {
    choose_paths(PathDialogKind::Files, title.as_deref())
}

#[tauri::command(async)]
pub fn select_send_folders(title: Option<String>) -> Result<Vec<String>, String> {
    choose_paths(PathDialogKind::Folders, title.as_deref())
}

#[tauri::command(async)]
pub fn select_manual_bundle_source_dir(title: Option<String>) -> Result<Option<String>, String> {
    Ok(
        choose_paths(PathDialogKind::BundleSourceFolder, title.as_deref())?
            .into_iter()
            .next(),
    )
}

/// 选择窗口从现在的保存位置打开（还没建出来就从它上一级打开）。
#[tauri::command(async)]
pub fn select_receive_dir(
    state: State<'_, AppState>,
    title: Option<String>,
) -> Result<Option<String>, String> {
    let current = state
        .config
        .lock()
        .map(|config| expand_home_dir(&config.receive_dir))
        .unwrap_or_else(|_| default_receive_dir());
    Ok(choose_paths_from(
        PathDialogKind::ReceiveFolder,
        title.as_deref(),
        Some(&current),
    )?
    .into_iter()
    .next())
}

/// 改回 NekoLattice 自己的收件文件夹，不存在就建好；返回展开后的路径。
#[tauri::command(async)]
pub fn use_default_receive_dir(state: State<'_, AppState>) -> Result<String, String> {
    let path = default_receive_dir();
    crate::folder_icon::create_receive_folder(&path)
        .map_err(|error| format!("无法创建接收目录 {}: {error}", path.display()))?;
    persist_receive_dir_path(&state, &path)?;
    Ok(path.display().to_string())
}

#[tauri::command(async)]
pub fn set_receive_dir(state: State<'_, AppState>, receive_dir: String) -> Result<(), String> {
    persist_receive_dir(&state, &receive_dir)
}

#[tauri::command(async)]
pub fn set_receive_port(state: State<'_, AppState>, receive_port: u16) -> Result<(), String> {
    persist_receive_port(&state, receive_port)
}

#[tauri::command(async)]
pub fn set_receive_policy(
    state: State<'_, AppState>,
    receive_policy: String,
) -> Result<(), String> {
    let receive_policy = receive_policy_from_input(&receive_policy)?;
    persist_receive_policy(&state, receive_policy)
}

#[tauri::command(async)]
pub fn set_device_name(state: State<'_, AppState>, device_name: String) -> Result<String, String> {
    persist_device_name(&state, &device_name)
}

#[tauri::command(async)]
pub fn set_organize_receive_by_device(
    state: State<'_, AppState>,
    enabled: bool,
) -> Result<(), String> {
    let mut config = state.config.lock().map_err(|error| error.to_string())?;
    if config.organize_receive_by_device == enabled {
        return Ok(());
    }
    let mut next_config = config.clone();
    next_config.organize_receive_by_device = enabled;
    save_app_config(&next_config)?;
    *config = next_config;
    Ok(())
}

/// 让附近的设备发现这台电脑（局域网 mDNS 广播）。关掉后发现服务停止广播，
/// 这台电脑仍能看到别人，已配对的设备也还能按记住的地址发过来。
#[tauri::command(async)]
pub fn set_discovery_enabled(state: State<'_, AppState>, enabled: bool) -> Result<(), String> {
    let mut config = state.config.lock().map_err(|error| error.to_string())?;
    if config.discovery_enabled == enabled {
        return Ok(());
    }
    let mut next_config = config.clone();
    next_config.discovery_enabled = enabled;
    save_app_config(&next_config)?;
    *config = next_config;
    Ok(())
}

#[tauri::command(async)]
pub fn set_iroh_receive_mode(state: State<'_, AppState>, mode: String) -> Result<(), String> {
    let mode = nekolattice_core::IrohReceiveMode::parse(mode.trim())
        .ok_or_else(|| "未知跨网收件模式（off/direct/relay）".to_string())?;
    let mut config = state.config.lock().map_err(|error| error.to_string())?;
    if config.iroh_receive_mode == mode {
        return Ok(());
    }
    let mut next_config = config.clone();
    next_config.iroh_receive_mode = mode;
    save_app_config(&next_config)?;
    *config = next_config;
    Ok(())
}

#[tauri::command(async)]
pub fn set_send_limit(state: State<'_, AppState>, send_limit_kbps: u32) -> Result<(), String> {
    let send_limit_kbps = send_limit_kbps.min(1_000_000);
    let mut config = state.config.lock().map_err(|error| error.to_string())?;
    if config.send_limit_kbps == send_limit_kbps {
        return Ok(());
    }
    let mut next_config = config.clone();
    next_config.send_limit_kbps = send_limit_kbps;
    save_app_config(&next_config)?;
    *config = next_config;
    Ok(())
}

#[tauri::command(async)]
pub fn open_path(path: String) -> Result<(), String> {
    let target = expand_home_dir(path.trim());
    if !target.exists() {
        return Err(format!("路径不存在：{}", target.display()));
    }

    open_path_with_system(target)
}

pub(crate) fn persist_receive_dir(state: &AppState, receive_dir: &str) -> Result<(), String> {
    if receive_dir.trim().is_empty() {
        return Err("接收目录不能为空".to_string());
    }
    let receive_dir_path = expand_home_dir(receive_dir);
    crate::folder_icon::create_receive_folder(&receive_dir_path)
        .map_err(|error| format!("无法创建接收目录 {}: {error}", receive_dir_path.display()))?;
    persist_receive_dir_path(state, &receive_dir_path)
}

pub(crate) fn persist_receive_dir_path(
    state: &AppState,
    receive_dir_path: &Path,
) -> Result<(), String> {
    let receive_dir = receive_dir_path.display().to_string();
    let mut config = state.config.lock().map_err(|error| error.to_string())?;
    if config.receive_dir == receive_dir {
        return Ok(());
    }
    let mut next_config = config.clone();
    next_config.receive_dir = receive_dir;
    save_app_config(&next_config)?;
    *config = next_config;
    Ok(())
}

pub(crate) fn persist_receive_policy(
    state: &AppState,
    receive_policy: ReceivePolicy,
) -> Result<(), String> {
    let mut config = state.config.lock().map_err(|error| error.to_string())?;
    if config.receive_policy == receive_policy {
        return Ok(());
    }

    let mut next_config = config.clone();
    next_config.receive_policy = receive_policy;
    save_app_config(&next_config)?;
    *config = next_config;
    Ok(())
}

pub(crate) fn persist_receive_port(state: &AppState, receive_port: u16) -> Result<(), String> {
    if receive_port == 0 {
        return Err("端口必须是 1-65535".to_string());
    }

    let mut config = state.config.lock().map_err(|error| error.to_string())?;
    if config.receive_port == receive_port {
        return Ok(());
    }

    let mut next_config = config.clone();
    next_config.receive_port = receive_port;
    save_app_config(&next_config)?;
    *config = next_config;
    Ok(())
}

pub(crate) fn persist_device_name(state: &AppState, device_name: &str) -> Result<String, String> {
    let device_name = state.device_identity.save_device_name(device_name)?;
    let mut config = state.config.lock().map_err(|error| error.to_string())?;
    if config.device_name == device_name {
        return Ok(device_name);
    }

    config.device_name = device_name.clone();
    Ok(device_name)
}

pub(crate) fn receive_policy_from_input(value: &str) -> Result<ReceivePolicy, String> {
    match value {
        "always_ask" => Ok(ReceivePolicy::AlwaysAsk),
        "auto_accept_trusted" => Ok(ReceivePolicy::AutoAcceptTrusted),
        "block_all" => Ok(ReceivePolicy::BlockAll),
        _ => Err("未知接收策略".to_string()),
    }
}
