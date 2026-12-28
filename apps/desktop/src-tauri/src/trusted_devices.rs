use nekolattice_core::now_ms;
use std::collections::HashSet;
use std::fs;
use std::path::PathBuf;

use nekolattice_core::{Device, DevicePlatform};
use nekolattice_protocol::{DeviceIdentity, DeviceIdentityPublicKey};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::device_identity::app_config_dir;

const TRUSTED_DEVICES_SCHEMA_VERSION: u16 = 1;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TrustedDeviceRecord {
    pub schema_version: u16,
    pub device_id: String,
    pub device_name: String,
    /// 用户给设备起的备注名（显示优先于 device_name）
    pub alias: Option<String>,
    pub platform: String,
    pub host: String,
    pub port: u16,
    pub public_key: String,
    pub public_key_fingerprint: String,
    pub pairing_code: String,
    pub paired_at_ms: u128,
    pub last_seen_at_ms: u128,
}

#[derive(Debug, Clone, Deserialize)]
struct TrustedDeviceRecordRaw {
    pub schema_version: Option<u16>,
    pub device_id: Option<String>,
    pub device_name: Option<String>,
    pub alias: Option<String>,
    pub platform: Option<String>,
    pub host: Option<String>,
    pub port: Option<u16>,
    pub public_key: Option<String>,
    pub public_key_fingerprint: Option<String>,
    pub pairing_code: Option<String>,
    pub paired_at_ms: Option<u128>,
    pub last_seen_at_ms: Option<u128>,
}

pub fn load_trusted_devices() -> Result<Vec<TrustedDeviceRecord>, String> {
    let path = trusted_devices_file_path()?;
    if !path.exists() {
        return Ok(Vec::new());
    }

    let content = fs::read_to_string(&path)
        .map_err(|error| format!("无法读取可信设备文件 {}: {error}", path.display()))?;
    parse_trusted_devices(&content, &path.display().to_string())
}

pub fn save_trusted_devices(records: &[TrustedDeviceRecord]) -> Result<(), String> {
    let path = trusted_devices_file_path()?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|error| format!("无法创建可信设备目录 {}: {error}", parent.display()))?;
    }
    let json = serde_json::to_string_pretty(records)
        .map_err(|error| format!("无法序列化可信设备: {error}"))?;
    crate::atomic_file::replace_private_file(&path, json.as_bytes())
        .map_err(|error| format!("无法写入可信设备文件 {}: {error}", path.display()))
}

pub fn trust_device_record(
    local_identity: &DeviceIdentity,
    device: &Device,
) -> Result<TrustedDeviceRecord, String> {
    let Some(public_key_fingerprint) = device.public_key_fingerprint.clone() else {
        return Err("这个设备缺少公开指纹，当前不能加入可信设备。".to_string());
    };
    let Some(public_key) = device.public_key.clone() else {
        return Err("这个设备缺少长期公钥，当前不能加入可信设备。".to_string());
    };
    validate_public_key_pair(&public_key, &public_key_fingerprint)?;
    let now = now_ms();
    Ok(TrustedDeviceRecord {
        schema_version: TRUSTED_DEVICES_SCHEMA_VERSION,
        device_id: device.id.as_str().to_string(),
        device_name: device.name.clone(),
        alias: None,
        platform: platform_to_string(device.platform).to_string(),
        host: device.host.clone(),
        port: device.port,
        public_key,
        pairing_code: pairing_code_for_values(
            &local_identity.device_id,
            &local_identity.public_key_fingerprint,
            device.id.as_str(),
            &public_key_fingerprint,
        ),
        public_key_fingerprint,
        paired_at_ms: now,
        last_seen_at_ms: now,
    })
}

pub fn pairing_code_for_device(local_identity: &DeviceIdentity, device: &Device) -> Option<String> {
    let fingerprint = device.public_key_fingerprint.as_ref()?;
    Some(pairing_code_for_values(
        &local_identity.device_id,
        &local_identity.public_key_fingerprint,
        device.id.as_str(),
        fingerprint,
    ))
}

#[allow(clippy::too_many_arguments)] // _at 参数化测试辅助的既有签名风格
pub fn trusted_device_record_from_remote(
    local_identity: &DeviceIdentity,
    device_id: String,
    device_name: String,
    platform: String,
    host: String,
    port: u16,
    public_key: String,
    public_key_fingerprint: String,
) -> Result<TrustedDeviceRecord, String> {
    validate_public_key_pair(&public_key, &public_key_fingerprint)?;
    let now = now_ms();
    Ok(TrustedDeviceRecord {
        schema_version: TRUSTED_DEVICES_SCHEMA_VERSION,
        alias: None,
        pairing_code: pairing_code_for_values(
            &local_identity.device_id,
            &local_identity.public_key_fingerprint,
            &device_id,
            &public_key_fingerprint,
        ),
        device_id,
        device_name,
        platform,
        host,
        port,
        public_key,
        public_key_fingerprint,
        paired_at_ms: now,
        last_seen_at_ms: now,
    })
}

/// 设置备注名：去空白、截断 32 字符、空值清除；返回更新后的记录。
pub fn set_alias_on_trusted_device(
    records: &mut [TrustedDeviceRecord],
    device_id: &str,
    alias: &str,
) -> Option<TrustedDeviceRecord> {
    let trimmed = alias.trim();
    let next_alias = if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.chars().take(32).collect::<String>())
    };
    let record = records
        .iter_mut()
        .find(|record| record.device_id == device_id)?;
    record.alias = next_alias;
    Some(record.clone())
}

pub fn upsert_trusted_device(
    records: &mut Vec<TrustedDeviceRecord>,
    mut next_record: TrustedDeviceRecord,
) -> Result<(), String> {
    if let Some(record) = records
        .iter_mut()
        .find(|record| record.device_id == next_record.device_id)
    {
        // A repeat pairing may update contact details, never silently replace a pin.
        if record.public_key != next_record.public_key
            || record.public_key_fingerprint != next_record.public_key_fingerprint
        {
            return Err("设备身份已变更，请核对后先解除原配对".into());
        }
        next_record.alias = record.alias.clone();
        *record = next_record;
    } else {
        records.push(next_record);
    }
    normalize_trusted_devices(records);
    Ok(())
}

pub fn refresh_trusted_device_contact(
    records: &mut Vec<TrustedDeviceRecord>,
    device_id: &str,
    public_key: &str,
    public_key_fingerprint: &str,
    device_name: Option<&str>,
    seen_at_ms: u128,
) -> bool {
    let Some(record) = records.iter_mut().find(|record| {
        trusted_record_matches_identity(device_id, public_key, public_key_fingerprint, record)
    }) else {
        return false;
    };

    let mut changed = false;
    if record.last_seen_at_ms < seen_at_ms {
        record.last_seen_at_ms = seen_at_ms;
        changed = true;
    }

    if let Some(device_name) = device_name.map(str::trim).filter(|value| !value.is_empty()) {
        if record.device_name != device_name {
            record.device_name = device_name.to_string();
            changed = true;
        }
    }

    if changed {
        normalize_trusted_devices(records);
    }
    changed
}

fn normalize_trusted_devices(records: &mut Vec<TrustedDeviceRecord>) {
    sort_trusted_devices(records);
    let mut seen_device_ids = HashSet::new();
    records.retain(|record| seen_device_ids.insert(record.device_id.clone()));
}

fn retain_usable_trusted_devices(records: &mut Vec<TrustedDeviceRecord>) {
    records.retain(|record| validate_trusted_device(record).is_ok());
}

fn parse_trusted_devices(
    content: &str,
    source_label: &str,
) -> Result<Vec<TrustedDeviceRecord>, String> {
    let raw_records = serde_json::from_str::<Vec<TrustedDeviceRecordRaw>>(content)
        .map_err(|error| format!("可信设备文件格式无效 {source_label}: {error}"))?;
    let mut records: Vec<TrustedDeviceRecord> = raw_records
        .into_iter()
        .filter_map(trusted_device_record_from_raw)
        .collect();
    retain_usable_trusted_devices(&mut records);
    normalize_trusted_devices(&mut records);
    Ok(records)
}

fn trusted_device_record_from_raw(raw: TrustedDeviceRecordRaw) -> Option<TrustedDeviceRecord> {
    Some(TrustedDeviceRecord {
        schema_version: raw.schema_version?,
        device_id: raw.device_id?,
        device_name: raw.device_name?,
        alias: raw.alias,
        platform: raw.platform?,
        host: raw.host?,
        port: raw.port?,
        public_key: raw.public_key?,
        public_key_fingerprint: raw.public_key_fingerprint?,
        pairing_code: raw.pairing_code?,
        paired_at_ms: raw.paired_at_ms?,
        last_seen_at_ms: raw.last_seen_at_ms?,
    })
}

fn sort_trusted_devices(records: &mut [TrustedDeviceRecord]) {
    records.sort_by(|left, right| {
        right
            .last_seen_at_ms
            .cmp(&left.last_seen_at_ms)
            .then_with(|| right.paired_at_ms.cmp(&left.paired_at_ms))
            .then_with(|| left.device_name.cmp(&right.device_name))
            .then_with(|| left.device_id.cmp(&right.device_id))
    });
}

pub fn trusted_record_matches(device: &Device, record: &TrustedDeviceRecord) -> bool {
    device
        .public_key
        .as_ref()
        .zip(device.public_key_fingerprint.as_ref())
        .is_some_and(|(public_key, fingerprint)| {
            trusted_record_matches_identity(device.id.as_str(), public_key, fingerprint, record)
        })
}

pub fn trusted_record_matches_identity(
    device_id: &str,
    public_key: &str,
    public_key_fingerprint: &str,
    record: &TrustedDeviceRecord,
) -> bool {
    record.device_id == device_id
        && record.public_key == public_key
        && record.public_key_fingerprint == public_key_fingerprint
}

fn validate_trusted_device(record: &TrustedDeviceRecord) -> Result<(), String> {
    if record.schema_version != TRUSTED_DEVICES_SCHEMA_VERSION {
        return Err(format!("不支持的可信设备版本: {}", record.schema_version));
    }
    if record.device_id.trim().is_empty() {
        return Err("可信设备缺少 device_id".to_string());
    }
    if record.public_key.trim().is_empty() {
        return Err("可信设备缺少 public_key".to_string());
    }
    validate_public_key_pair(&record.public_key, &record.public_key_fingerprint)?;
    if record.pairing_code.trim().is_empty() {
        return Err("可信设备缺少 pairing_code".to_string());
    }
    Ok(())
}

fn validate_public_key_pair(public_key: &str, fingerprint: &str) -> Result<(), String> {
    let public_key = DeviceIdentityPublicKey::from_encoded(public_key)
        .map_err(|error| format!("{:?}: {}", error.code, error.message))?;
    if public_key.fingerprint != fingerprint {
        return Err("可信设备 public_key_fingerprint 与 public_key 不匹配".to_string());
    }
    Ok(())
}

fn trusted_devices_file_path() -> Result<PathBuf, String> {
    Ok(app_config_dir()?.join("trusted_devices.json"))
}

pub fn pairing_code_for_values(
    local_device_id: &str,
    local_fingerprint: &str,
    remote_device_id: &str,
    remote_fingerprint: &str,
) -> String {
    let mut parts = [
        format!("{local_device_id}|{local_fingerprint}"),
        format!("{remote_device_id}|{remote_fingerprint}"),
    ];
    parts.sort();
    let digest = Sha256::digest(parts.join("\n").as_bytes());
    let hex = hex::encode(digest);
    format!(
        "{}-{}",
        hex[..3].to_ascii_uppercase(),
        hex[3..6].to_ascii_uppercase()
    )
}

fn platform_to_string(platform: DevicePlatform) -> &'static str {
    match platform {
        DevicePlatform::MacOS => "macos",
        DevicePlatform::Windows => "windows",
        DevicePlatform::Linux => "linux",
        DevicePlatform::Unknown => "unknown",
    }
}

#[cfg(test)]
mod tests;
