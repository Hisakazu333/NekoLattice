// bundle 清理：按 bundle_id 删除单个暂存 bundle、按修改时间批量清理过期条目。
use std::{fs, path::Path, time::SystemTime};

use nekolattice_core::{NekoDropError, NekoDropResult};

use super::detect::detect_bundle_directory;
use super::fsutil::validate_bundle_id_for_staging;
use super::paths::{bundle_writer, directory, io_error, work_directory};
use super::staging::list_staged_before;
use crate::exclusive::rename_new;

pub fn delete_staged_bundle(staging_root: &Path, bundle_id: &str) -> NekoDropResult<bool> {
    validate_bundle_id_for_staging(bundle_id)?;
    let _writer = bundle_writer();
    if !directory(staging_root).map_err(|e| io_error(staging_root, e))? {
        return Ok(false);
    }
    remove_verified(staging_root, bundle_id)
}

// The list may be stale. Check the exact directory that was taken out of circulation,
// and put it back without overwriting a replacement if it no longer matches the card.
fn remove_verified(staging_root: &Path, bundle_id: &str) -> NekoDropResult<bool> {
    let path = staging_root.join(bundle_id);
    if !directory(&path).map_err(|e| io_error(&path, e))? {
        return Ok(false);
    }
    let work = work_directory(staging_root, "stage")?;
    let previous = work.join("previous");
    let result = (|| {
        rename_new(&path, &previous).map_err(|e| io_error(&path, e))?;
        if !matches!(detect_bundle_directory(&previous), Ok(Some(bundle)) if bundle.manifest.bundle_id == bundle_id)
        {
            rename_new(&previous, &path).map_err(|e| io_error(&previous, e))?;
            return Err(NekoDropError::Storage("staged bundle changed".into()));
        }
        fs::remove_dir_all(&previous).map_err(|e| io_error(&previous, e))?;
        Ok(true)
    })();
    let _ = fs::remove_dir(&work);
    result
}

pub fn prune_staged_bundles_older_than(
    staging_root: &Path,
    cutoff: SystemTime,
) -> NekoDropResult<Vec<String>> {
    let mut pruned = Vec::new();
    for staged in list_staged_before(staging_root, Some(cutoff))? {
        let _writer = bundle_writer();
        if !directory(&staged.staging_path).unwrap_or(false) {
            continue;
        }
        let modified = fs::symlink_metadata(&staged.staging_path)
            .and_then(|metadata| metadata.modified())
            .map_err(|error| {
                NekoDropError::Storage(format!(
                    "failed to read staged bundle modified time {}: {error}",
                    staged.staging_path.display()
                ))
            })?;
        if modified < cutoff {
            let bundle_id = staged.detected.manifest.bundle_id;
            if staged.staging_path == staging_root.join(&bundle_id)
                && remove_verified(staging_root, &bundle_id)?
            {
                pruned.push(bundle_id);
            }
        }
    }
    Ok(pruned)
}
