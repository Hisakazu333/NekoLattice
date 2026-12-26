//! Copy and verify before publication. A failed restaging must leave the previous copy usable.
use std::{fs, path::Path, time::SystemTime};

use nekolattice_core::{NekoDropError, NekoDropResult};

use super::detect::{detect_bundle_directory, detect_with_check};
use super::fsutil::validate_bundle_id_for_staging;
use super::paths::{bundle_writer, directory, io_error, work_directory};
use super::preview::Check;
use super::types::{DetectedBundle, StagedBundle};
use crate::exclusive::rename_new;

pub fn stage_bundle_directory(
    source_root: &Path,
    staging_root: &Path,
) -> NekoDropResult<StagedBundle> {
    let mut detected = detect_bundle_directory(source_root)?
        .ok_or_else(|| NekoDropError::Storage("bundle.json is required for staging".into()))?;
    let id = &detected.manifest.bundle_id;
    validate_bundle_id_for_staging(id)?;
    fs::create_dir_all(staging_root).map_err(|e| io_error(staging_root, e))?;
    directory(staging_root).map_err(|e| io_error(staging_root, e))?;
    let staging_path = staging_root.join(id);
    let source = fs::canonicalize(source_root).map_err(|e| io_error(source_root, e))?;
    let target = if directory(&staging_path).map_err(|e| io_error(&staging_path, e))? {
        fs::canonicalize(&staging_path).map_err(|e| io_error(&staging_path, e))?
    } else {
        fs::canonicalize(staging_root)
            .map_err(|e| io_error(staging_root, e))?
            .join(id)
    };
    if source == target {
        detected.root_path = staging_path.clone();
        return Ok(StagedBundle {
            staging_path,
            detected,
        });
    }
    if source.starts_with(&target) || target.starts_with(&source) {
        return Err(NekoDropError::Storage(
            "bundle source and staging destination overlap".into(),
        ));
    }

    let work = work_directory(staging_root, "stage")?;
    let next = work.join("next");
    let result = copy_verified(&detected, &next)
        .and_then(|()| publish_stage(&work, &next, &staging_path, id));
    if result.is_err() {
        let _ = fs::remove_dir_all(&next);
    }
    // Never sweep the parent. It may still contain an unrecognized or unrecoverable previous copy.
    let _ = fs::remove_dir(&work);
    result?;
    detected.root_path = staging_path.clone();
    Ok(StagedBundle {
        staging_path,
        detected,
    })
}

fn copy_verified(source: &DetectedBundle, next: &Path) -> NekoDropResult<()> {
    fs::create_dir_all(next.join("files")).map_err(|e| io_error(next, e))?;
    copy_required_root_file(&source.root_path, next, "bundle.json")?;
    copy_required_root_file(&source.root_path, next, "checksums.json")?;
    if source.permissions.is_some() {
        copy_required_root_file(&source.root_path, next, "permissions.json")?;
    }
    for file in &source.manifest.files {
        copy_bundle_file(&source.root_path, next, &file.path)?;
    }
    let copy = detect_bundle_directory(next)?
        .ok_or_else(|| NekoDropError::Storage("staged bundle is missing its manifest".into()))?;
    if copy.manifest != source.manifest
        || copy.permissions != source.permissions
        || copy.checksums != source.checksums
    {
        return Err(NekoDropError::Storage(
            "bundle changed during staging".into(),
        ));
    }
    Ok(())
}

fn publish_stage(work: &Path, next: &Path, destination: &Path, id: &str) -> NekoDropResult<()> {
    let previous = work.join("previous");
    {
        let _writer = bundle_writer();
        let replacing = directory(destination).map_err(|e| io_error(destination, e))?;
        if replacing {
            rename_new(destination, &previous).map_err(|e| io_error(destination, e))?;
        }
        if let Err(error) = rename_new(next, destination) {
            if replacing && rename_new(&previous, destination).is_err() {
                return Err(NekoDropError::Storage(format!(
                    "could not publish bundle, previous copy retained at {}: {error}",
                    previous.display()
                )));
            }
            return Err(io_error(destination, error));
        }
        if !replacing {
            return Ok(());
        }
    }
    // Only a verified cache entry is disposable. Unexpected contents remain in previous/.
    if matches!(detect_bundle_directory(&previous), Ok(Some(old)) if old.manifest.bundle_id == id) {
        let _ = fs::remove_dir_all(&previous);
    }
    Ok(())
}

pub fn list_staged_bundles(staging_root: &Path) -> NekoDropResult<Vec<StagedBundle>> {
    list_staged_before(staging_root, None)
}

pub(super) fn list_staged_before(
    staging_root: &Path,
    cutoff: Option<SystemTime>,
) -> NekoDropResult<Vec<StagedBundle>> {
    if !staging_root.exists() {
        return Ok(Vec::new());
    }
    let metadata = fs::symlink_metadata(staging_root).map_err(|error| {
        NekoDropError::Storage(format!(
            "failed to read bundle staging root {}: {error}",
            staging_root.display()
        ))
    })?;
    if !metadata.is_dir() || crate::exclusive::is_reparse_point(&metadata) {
        return Err(NekoDropError::Storage(format!(
            "bundle staging root is not a directory: {}",
            staging_root.display()
        )));
    }

    let mut staged_bundles = Vec::new();
    for entry in fs::read_dir(staging_root).map_err(|error| {
        NekoDropError::Storage(format!(
            "failed to read bundle staging root {}: {error}",
            staging_root.display()
        ))
    })? {
        let entry = entry.map_err(|error| {
            NekoDropError::Storage(format!("failed to read staged bundle entry: {error}"))
        })?;
        let file_type = entry.file_type().map_err(|error| {
            NekoDropError::Storage(format!(
                "failed to read staged bundle file type {}: {error}",
                entry.path().display()
            ))
        })?;
        if !file_type.is_dir() {
            continue;
        }

        let Ok(bundle_id) = entry.file_name().into_string() else {
            continue;
        };
        let Ok(metadata) = fs::symlink_metadata(entry.path()) else {
            continue;
        };
        if crate::exclusive::is_reparse_point(&metadata) {
            continue;
        }
        // Expiry runs on a timer. Do not hash new payloads just to check their age.
        if cutoff.is_some_and(|limit| !metadata.modified().is_ok_and(|time| time < limit)) {
            continue;
        }
        // 条目级隔离：单个损坏或外来目录不能让整个 staging 列表失败，
        // 否则其余完好 bundle 全部不可见，过期清理也会失效。
        let detected = match validate_bundle_id_for_staging(&bundle_id).and_then(|()| {
            let check = if cutoff.is_some() {
                Check::Full
            } else {
                Check::Listing
            };
            detect_with_check(&entry.path(), check)
        }) {
            Ok(Some(detected)) if detected.manifest.bundle_id == bundle_id => detected,
            Ok(Some(_)) => continue,
            Ok(None) => continue,
            Err(error) => {
                eprintln!(
                    "nekolattice-storage: skipping unreadable staged bundle {} ({error})",
                    entry.path().display()
                );
                continue;
            }
        };
        staged_bundles.push(StagedBundle {
            staging_path: entry.path(),
            detected,
        });
    }

    staged_bundles.sort_by(|left, right| {
        left.detected
            .manifest
            .bundle_id
            .cmp(&right.detected.manifest.bundle_id)
    });
    Ok(staged_bundles)
}

fn copy_required_root_file(
    source_root: &Path,
    staging_path: &Path,
    name: &str,
) -> NekoDropResult<()> {
    fs::copy(source_root.join(name), staging_path.join(name)).map_err(|error| {
        NekoDropError::Storage(format!("failed to copy bundle root file {name}: {error}"))
    })?;
    Ok(())
}

fn copy_bundle_file(
    source_root: &Path,
    staging_path: &Path,
    relative_path: &str,
) -> NekoDropResult<()> {
    let source = source_root.join(relative_path);
    let destination = staging_path.join(relative_path);
    if let Some(parent) = destination.parent() {
        fs::create_dir_all(parent).map_err(|error| {
            NekoDropError::Storage(format!(
                "failed to create staged bundle directory {}: {error}",
                parent.display()
            ))
        })?;
    }
    fs::copy(&source, &destination).map_err(|error| {
        NekoDropError::Storage(format!(
            "failed to copy bundle file {}: {error}",
            relative_path
        ))
    })?;
    Ok(())
}
