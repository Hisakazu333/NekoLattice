//! Build a manual export in an exclusive directory. Never replace a queued package.
use std::{collections::BTreeMap, fs, path::Path};

use nekolattice_core::{NekoDropError, NekoDropResult};
use nekolattice_protocol::{
    BundleChecksums, BundleCompatibility, BundleFile, BundleManifest, BundleSummary, Capability,
    BUNDLE_CHECKSUM_SHA256, BUNDLE_SCHEMA_V1,
};
use walkdir::WalkDir;

use crate::{checksum::sha256_file, exclusive::rename_new, finder_icon::is_finder_icon};

use super::detect::detect_bundle_directory;
use super::fsutil::{
    path_to_bundle_manifest_path, validate_bundle_id_for_staging, write_json_file,
};
use super::paths::{directory, io_error, work_directory};
use super::types::{DetectedBundle, ManualBundleCreateRequest, StagedBundle};

pub fn create_manual_bundle_directory(
    request: ManualBundleCreateRequest,
) -> NekoDropResult<StagedBundle> {
    validate_bundle_id_for_staging(&request.bundle_id)?;
    if request.display_name.trim().is_empty() {
        return Err(NekoDropError::Storage(
            "bundle display_name is required".into(),
        ));
    }
    if request.source_app.trim().is_empty() {
        return Err(NekoDropError::Storage(
            "bundle source_app is required".into(),
        ));
    }
    if !request.source_path.is_dir() {
        return Err(NekoDropError::Storage(format!(
            "bundle source must be a directory: {}",
            request.source_path.display()
        )));
    }

    let root = &request.output_root;
    fs::create_dir_all(root).map_err(|e| io_error(root, e))?;
    directory(root).map_err(|e| io_error(root, e))?;
    let output = fs::canonicalize(root).map_err(|e| io_error(root, e))?;
    let source =
        fs::canonicalize(&request.source_path).map_err(|e| io_error(&request.source_path, e))?;
    if output.starts_with(&source) || source.starts_with(&output) {
        return Err(NekoDropError::Storage(
            "bundle source and output overlap".into(),
        ));
    }
    let target = root.join(&request.bundle_id);
    if target.try_exists().map_err(|e| io_error(&target, e))? {
        return Err(NekoDropError::Storage(
            "bundle output already exists".into(),
        ));
    }

    let work = work_directory(root, "export")?;
    let result = write_manual_payload(request, &work).and_then(|mut detected| {
        rename_new(&work, &target).map_err(|e| io_error(&target, e))?;
        detected.root_path = target.clone();
        Ok(StagedBundle {
            staging_path: target,
            detected,
        })
    });
    if result.is_err() {
        let _ = fs::remove_dir_all(&work);
    }
    result
}

fn write_manual_payload(
    request: ManualBundleCreateRequest,
    bundle_root: &Path,
) -> NekoDropResult<DetectedBundle> {
    fs::create_dir_all(bundle_root.join("files")).map_err(|error| {
        NekoDropError::Storage(format!(
            "failed to create bundle directory {}: {error}",
            bundle_root.display()
        ))
    })?;

    let mut bundle_files = Vec::new();
    let mut checksums = BTreeMap::new();
    for entry in WalkDir::new(&request.source_path)
        .follow_links(false)
        .sort_by_file_name()
    {
        let entry = entry.map_err(|error| {
            NekoDropError::Storage(format!(
                "failed to scan bundle source {}: {error}",
                request.source_path.display()
            ))
        })?;
        let path = entry.path();
        let metadata = fs::symlink_metadata(path).map_err(|error| {
            NekoDropError::Storage(format!(
                "failed to read bundle source {}: {error}",
                path.display()
            ))
        })?;
        if metadata.file_type().is_symlink() {
            return Err(NekoDropError::Storage(format!(
                "bundle source symlinks are not supported: {}",
                path.display()
            )));
        }
        if metadata.is_dir() || is_finder_icon(entry.file_name()) {
            continue;
        }
        if !metadata.is_file() {
            return Err(NekoDropError::Storage(format!(
                "unsupported bundle source entry: {}",
                path.display()
            )));
        }

        let relative = path.strip_prefix(&request.source_path).map_err(|error| {
            NekoDropError::Storage(format!(
                "failed to normalize bundle source {}: {error}",
                path.display()
            ))
        })?;
        let bundle_path = path_to_bundle_manifest_path(relative)?;
        let destination = bundle_root.join(&bundle_path);
        if let Some(parent) = destination.parent() {
            fs::create_dir_all(parent).map_err(|error| {
                NekoDropError::Storage(format!(
                    "failed to create bundle payload directory {}: {error}",
                    parent.display()
                ))
            })?;
        }
        fs::copy(path, &destination).map_err(|error| {
            NekoDropError::Storage(format!(
                "failed to copy bundle payload {}: {error}",
                path.display()
            ))
        })?;
        let checksum = sha256_file(&destination)?;
        bundle_files.push(BundleFile {
            path: bundle_path.clone(),
            size: metadata.len(),
            sha256: checksum.value.clone(),
            role: "payload".to_string(),
        });
        checksums.insert(bundle_path, checksum.value);
    }

    if bundle_files.is_empty() {
        return Err(NekoDropError::Storage(
            "bundle source must contain at least one file".into(),
        ));
    }

    let manifest = BundleManifest {
        schema: BUNDLE_SCHEMA_V1.to_string(),
        bundle_id: request.bundle_id,
        bundle_type: request.bundle_type,
        display_name: request.display_name,
        source_app: request.source_app,
        created_at: request.created_at,
        sender: request.sender,
        compatibility: BundleCompatibility {
            min_nekolink_version: 1,
            required_capabilities: vec![Capability::BundleTransfer],
        },
        summary: BundleSummary {
            file_count: bundle_files.len(),
            total_bytes: bundle_files.iter().map(|file| file.size).sum(),
        },
        files: bundle_files,
    };
    let checksum_index = BundleChecksums {
        algorithm: BUNDLE_CHECKSUM_SHA256.to_string(),
        files: checksums,
    };

    write_json_file(&bundle_root.join("bundle.json"), &manifest)?;
    write_json_file(&bundle_root.join("checksums.json"), &checksum_index)?;
    if let Some(permissions) = request.permissions {
        write_json_file(&bundle_root.join("permissions.json"), &permissions)?;
    }

    detect_bundle_directory(bundle_root)?
        .ok_or_else(|| NekoDropError::Storage("created bundle is not detectable".into()))
}
