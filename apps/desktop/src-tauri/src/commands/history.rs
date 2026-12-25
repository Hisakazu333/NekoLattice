use super::*;

#[tauri::command(async)]
pub fn list_transfers(state: State<'_, AppState>) -> Result<Vec<TransferDto>, String> {
    let transfers = state
        .transfer_history
        .lock()
        .map_err(|error| error.to_string())?;
    Ok(transfers.iter().map(transfer_to_dto).collect())
}

#[tauri::command(async)]
pub fn delete_transfer(state: State<'_, AppState>, transfer_id: String) -> Result<(), String> {
    delete_transfer_history_record(&state.transfer_history, &transfer_id)
}

#[tauri::command(async)]
pub fn clear_transfer_history(
    state: State<'_, AppState>,
    transfer_ids: Vec<String>,
) -> Result<(), String> {
    clear_transfer_history_records(&state.transfer_history, &transfer_ids)
}

/// 接收的文本片段直达剪贴板：读取该接收记录里唯一的 .txt（≤2MB）内容。
/// Read the single received .txt of a receive record for one-tap clipboard copy.
#[tauri::command(async)]
pub fn read_received_text(
    state: State<'_, AppState>,
    transfer_id: String,
) -> Result<String, String> {
    let record = transfer_history_record_by_id(&state, &transfer_id)?;
    read_received_text_from_record(&record).map_err(|error| error.to_string())
}

pub(crate) fn read_received_text_from_record(
    record: &TransferHistoryRecord,
) -> Result<String, NekoDropError> {
    if record.direction != "receive" {
        return Err(NekoDropError::Storage("只有接收记录能读取文本".to_string()));
    }
    if !matches!(record.status.as_str(), "completed" | "succeeded" | "done") {
        return Err(NekoDropError::Storage(
            "传输未成功完成，无法读取文本".to_string(),
        ));
    }
    let invalid = || NekoDropError::Storage("这条记录不是单个文本片段".to_string());
    let [only_path] = record.received_paths.as_slice() else {
        return Err(invalid());
    };
    let path = Path::new(only_path);
    if record.file_count != 1
        || !path
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("txt"))
    {
        return Err(invalid());
    }
    let io_error = |error: std::io::Error| NekoDropError::Io {
        kind: error.kind().to_string(),
        message: error.to_string(),
    };
    let metadata = path.symlink_metadata().map_err(io_error)?;
    if !metadata.is_file() {
        return Err(invalid());
    }
    const MAX_RECEIVED_TEXT_BYTES: u64 = 2 * 1024 * 1024;
    let too_large = || NekoDropError::Storage("文本超过 2 MB 上限".to_string());
    if metadata.len() > MAX_RECEIVED_TEXT_BYTES {
        return Err(too_large());
    }
    // Also bound the actual read if a file grows after the metadata check.
    use std::io::Read;
    let file = std::fs::File::open(path).map_err(io_error)?;
    let mut text = String::new();
    file.take(MAX_RECEIVED_TEXT_BYTES + 1)
        .read_to_string(&mut text)
        .map_err(io_error)?;
    if text.len() as u64 > MAX_RECEIVED_TEXT_BYTES {
        return Err(too_large());
    }
    Ok(text)
}

pub(crate) fn transfer_history_record_by_id(
    state: &AppState,
    transfer_id: &str,
) -> Result<TransferHistoryRecord, String> {
    let transfers = state
        .transfer_history
        .lock()
        .map_err(|error| error.to_string())?;
    transfers
        .iter()
        .find(|record| record.id == transfer_id)
        .cloned()
        .ok_or_else(|| "找不到这条传输历史".to_string())
}
