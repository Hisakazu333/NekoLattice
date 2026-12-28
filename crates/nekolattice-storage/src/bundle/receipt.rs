//! V1 receipts remain readable. V2 binds rollback to verified files and a single import.
use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

use nekolattice_core::{NekoDropError, NekoDropResult};

use super::fsutil::{read_json_file, validate_bundle_id_for_staging, write_json_file};
use super::paths::{directory, ensure_directory, io_error, payload_path};
use super::types::{
    BundleImportReceipt, BUNDLE_IMPORT_RECEIPT_SCHEMA_V1, BUNDLE_IMPORT_RECEIPT_SCHEMA_V2,
};
use crate::exclusive::{is_reparse_point, rename_new};

const RECEIPTS: &str = ".nekodrop_import_receipts";
const CONSUMED: &str = "rolled-back";

pub(super) fn prepare_receipts(root: &Path) -> NekoDropResult<PathBuf> {
    let path = root.join(RECEIPTS);
    ensure_directory(&path).map_err(|e| io_error(&path, e))?;
    Ok(path)
}

fn receipt_path(root: &Path, receipt: &BundleImportReceipt) -> PathBuf {
    root.join(RECEIPTS).join(format!(
        "{}-{}.json",
        receipt.bundle_id, receipt.imported_at_ms
    ))
}

fn record_id(path: &Path) -> Option<(&str, u128)> {
    if !matches!(path.extension()?.to_str()?, "json" | CONSUMED) {
        return None;
    }
    let (id, milliseconds) = path.file_stem()?.to_str()?.rsplit_once('-')?;
    Some((id, milliseconds.parse().ok()?))
}

// Multiple imports can finish in one millisecond. Never reuse a live or consumed receipt.
pub(super) fn next_import_time(receipts: &Path, id: &str) -> NekoDropResult<u128> {
    let mut next = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    for entry in fs::read_dir(receipts).map_err(|e| io_error(receipts, e))? {
        let path = entry.map_err(|e| io_error(receipts, e))?.path();
        if let Some((name, stamp)) = record_id(&path) {
            if id == name {
                next = next.max(stamp.checked_add(1).ok_or_else(|| {
                    NekoDropError::Storage("invalid bundle receipt timestamp".into())
                })?);
            }
        }
    }
    Ok(next)
}

pub(super) fn publish_receipt(
    root: &Path,
    private_dir: &Path,
    receipt: &BundleImportReceipt,
) -> NekoDropResult<PathBuf> {
    validate_bundle_import_receipt(receipt)?;
    let path = receipt_path(root, receipt);
    let temp = private_dir.join("receipt.json");
    write_json_file(&temp, receipt)?;
    if path
        .with_extension(CONSUMED)
        .try_exists()
        .map_err(|e| io_error(&path, e))?
    {
        return Err(NekoDropError::Storage(
            "bundle receipt has already been consumed".into(),
        ));
    }
    rename_new(&temp, &path).map_err(|e| io_error(&path, e))?;
    Ok(path)
}

pub(super) fn consume_receipt(root: &Path, receipt: &BundleImportReceipt) -> NekoDropResult<()> {
    let path = receipt_path(root, receipt);
    // The filename is the commit record. A later import may reuse the same destination.
    rename_new(&path, &path.with_extension(CONSUMED)).map_err(|e| io_error(&path, e))
}

fn read_record(path: &Path) -> NekoDropResult<BundleImportReceipt> {
    let metadata = fs::symlink_metadata(path).map_err(|e| io_error(path, e))?;
    if !metadata.is_file() || is_reparse_point(&metadata) {
        return Err(NekoDropError::Storage("invalid bundle receipt file".into()));
    }
    let receipt: BundleImportReceipt = read_json_file(path)?;
    validate_bundle_import_receipt(&receipt)?;
    if record_id(path) != Some((&receipt.bundle_id, receipt.imported_at_ms)) {
        return Err(NekoDropError::Storage(
            "bundle receipt identity mismatch".into(),
        ));
    }
    Ok(receipt)
}

pub(super) fn receipt_block(root: &Path, receipt: &BundleImportReceipt) -> Option<&'static str> {
    if receipt.schema == BUNDLE_IMPORT_RECEIPT_SCHEMA_V1 {
        return Some("receipt_unverified");
    }
    if !directory(root).unwrap_or(false) || !directory(&root.join(RECEIPTS)).unwrap_or(false) {
        return Some("receipt_unverified");
    }
    let path = receipt_path(root, receipt);
    let consumed = path.with_extension(CONSUMED);
    match fs::symlink_metadata(&consumed) {
        Ok(_)
            if read_record(&consumed).as_ref().ok() == Some(receipt)
                && matches!(fs::symlink_metadata(&path), Err(e) if e.kind() == std::io::ErrorKind::NotFound) =>
        {
            return Some("already_rolled_back");
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
        _ => return Some("receipt_unverified"),
    }
    if read_record(&path).as_ref().ok() != Some(receipt) {
        return Some("receipt_unverified");
    }
    None
}

pub fn list_bundle_import_receipts(root: &Path) -> NekoDropResult<Vec<BundleImportReceipt>> {
    let receipts = root.join(RECEIPTS);
    if !directory(root).map_err(|e| io_error(root, e))?
        || !directory(&receipts).map_err(|e| io_error(&receipts, e))?
    {
        return Ok(Vec::new());
    }
    let mut records = Vec::new();
    // A broken newest record must not silently authorize undo of an older import.
    let mut damaged = BTreeMap::<String, u128>::new();
    for entry in fs::read_dir(&receipts).map_err(|e| io_error(&receipts, e))? {
        let path = entry.map_err(|e| io_error(&receipts, e))?.path();
        let Some((id, stamp)) = record_id(&path) else {
            continue;
        };
        match read_record(&path) {
            Ok(receipt) if Path::new(&receipt.destination_path).parent() == Some(root) => {
                records.push(receipt);
            }
            _ => {
                let latest = damaged.entry(id.to_owned()).or_default();
                *latest = (*latest).max(stamp);
            }
        }
    }
    records.retain(|record| {
        damaged
            .get(&record.bundle_id)
            .is_none_or(|stamp| record.imported_at_ms > *stamp)
    });
    records.sort_by(|a, b| {
        b.imported_at_ms
            .cmp(&a.imported_at_ms)
            .then_with(|| a.bundle_id.cmp(&b.bundle_id))
    });
    Ok(records)
}

pub(super) fn validate_bundle_import_receipt(receipt: &BundleImportReceipt) -> NekoDropResult<()> {
    let invalid = || NekoDropError::Storage("invalid bundle import receipt".into());
    if !matches!(
        receipt.schema.as_str(),
        BUNDLE_IMPORT_RECEIPT_SCHEMA_V1 | BUNDLE_IMPORT_RECEIPT_SCHEMA_V2
    ) {
        return Err(NekoDropError::Storage(format!(
            "unsupported bundle import receipt schema: {}",
            receipt.schema
        )));
    }
    validate_bundle_id_for_staging(&receipt.bundle_id)?;
    let destination = Path::new(&receipt.destination_path);
    let name = destination
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(invalid)?;
    let renamed = name
        .strip_prefix(&receipt.bundle_id)
        .and_then(|s| s.strip_prefix('-'))
        .and_then(|s| s.parse::<u128>().ok())
        .is_some_and(|index| index >= 2);
    if destination.parent().is_none()
        || !(name == receipt.bundle_id || (renamed && receipt.conflict_strategy == "rename"))
    {
        return Err(invalid());
    }

    let mut paths = BTreeSet::new();
    let mut allowed_directories = BTreeSet::new();
    for path in &receipt.imported_manifest_paths {
        let relative = payload_path(path)?;
        if !paths.insert(path) {
            return Err(invalid());
        }
        allowed_directories.insert("");
        for (end, _) in relative.match_indices('/') {
            allowed_directories.insert(&relative[..end]);
        }
    }
    for path in &receipt.skipped_manifest_paths {
        payload_path(path)?;
        if !paths.insert(path) {
            return Err(invalid());
        }
    }
    if receipt.schema == BUNDLE_IMPORT_RECEIPT_SCHEMA_V2
        && (receipt.imported_sha256.len() != receipt.imported_manifest_paths.len()
            || receipt.imported_manifest_paths.iter().any(|path| {
                !receipt.imported_sha256.get(path).is_some_and(|digest| {
                    digest.len() == 64 && digest.bytes().all(|b| b.is_ascii_hexdigit())
                })
            })
            || receipt
                .created_directories
                .iter()
                .any(|dir| !allowed_directories.remove(dir.as_str())))
    {
        return Err(invalid());
    }
    Ok(())
}
