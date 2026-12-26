//! Prepare and verify copies privately. Publish without overwriting files created after preview.
use std::{
    collections::BTreeMap,
    fs, io,
    path::{Path, PathBuf},
};

use nekolattice_core::{NekoDropError, NekoDropResult};

use super::detect::detect_bundle_directory;
use super::fsutil::validate_bundle_id_for_staging;
use super::paths::{
    directory, ensure_parents, io_error, matches_digest, parents_exist, payload_path,
    remove_created_directories, work_directory, IMPORT_WRITE,
};
use super::receipt::{next_import_time, prepare_receipts, publish_receipt};
use super::types::{
    BundleImportConflictStrategy, BundleImportPlan, BundleImportPlanFile, BundleImportPolicy,
    BundleImportReceipt, DetectedBundle, ImportedBundle, StagedBundle,
    BUNDLE_IMPORT_RECEIPT_SCHEMA_V2,
};
use crate::exclusive::{create_private, regular_reader, rename_new};

pub fn import_staged_bundle(
    staged_bundle_root: &Path,
    import_root: &Path,
) -> NekoDropResult<ImportedBundle> {
    import_staged_bundle_with_strategy(
        staged_bundle_root,
        import_root,
        BundleImportConflictStrategy::Reject,
    )
}

pub fn import_staged_bundle_with_strategy(
    staged_bundle_root: &Path,
    import_root: &Path,
    conflict_strategy: BundleImportConflictStrategy,
) -> NekoDropResult<ImportedBundle> {
    let _writer = IMPORT_WRITE
        .lock()
        .unwrap_or_else(|poison| poison.into_inner());
    let plan = plan_staged_bundle_import(staged_bundle_root, import_root)?;
    if !plan.import_allowed {
        return Err(NekoDropError::Storage(format!(
            "bundle is not importable: {}",
            plan.bundle_id
        )));
    }
    if plan.destination_exists && conflict_strategy == BundleImportConflictStrategy::Reject {
        return Err(NekoDropError::Storage(format!(
            "bundle import destination already exists: {}",
            plan.destination_path.display()
        )));
    }

    fs::create_dir_all(import_root).map_err(|error| {
        NekoDropError::Storage(format!(
            "failed to create bundle import root {}: {error}",
            import_root.display()
        ))
    })?;

    if !directory(import_root).map_err(|e| io_error(import_root, e))? {
        return Err(NekoDropError::Storage("bundle import root missing".into()));
    }
    let receipts = prepare_receipts(import_root)?;
    let imported_at_ms = next_import_time(&receipts, &plan.bundle_id)?;
    let destination = if conflict_strategy == BundleImportConflictStrategy::Rename {
        unique_destination(import_root, &plan.bundle_id, imported_at_ms)?
    } else {
        plan.destination_path.clone()
    };
    let mut receipt = BundleImportReceipt {
        schema: BUNDLE_IMPORT_RECEIPT_SCHEMA_V2.to_string(),
        bundle_id: plan.bundle_id.clone(),
        bundle_type: plan.bundle_type,
        display_name: plan.display_name.clone(),
        source_app: plan.source_app.clone(),
        destination_path: destination
            .to_str()
            .ok_or_else(|| {
                NekoDropError::Storage("bundle destination requires a UTF-8 path".into())
            })?
            .to_owned(),
        conflict_strategy: conflict_strategy.as_str().to_string(),
        imported_manifest_paths: Vec::new(),
        skipped_manifest_paths: Vec::new(),
        imported_at_ms,
        total_bytes: plan.total_bytes,
        imported_sha256: BTreeMap::new(),
        created_directories: Vec::new(),
    };

    let work = work_directory(&receipts, "import")?;
    let payload = work.join("payload");
    let mut published = Vec::new();
    let result = (|| {
        prepare_payload(
            staged_bundle_root,
            &payload,
            &plan,
            conflict_strategy,
            &mut receipt,
        )?;
        if conflict_strategy == BundleImportConflictStrategy::SkipConflicts
            && plan.destination_exists
        {
            merge_without_replacing(&payload, &destination, &mut receipt, &mut published)?;
        } else {
            rename_new(&payload, &destination).map_err(|e| io_error(&destination, e))?;
            published.clone_from(&receipt.imported_manifest_paths);
        }
        publish_receipt(import_root, &work, &receipt)
    })();
    if result.is_err() && !published.is_empty() {
        // A receipt write or publication failed. Never sweep a shared destination.
        for path in &published {
            let relative = payload_path(path)?;
            let target = destination.join(relative);
            if parents_exist(&destination, relative).unwrap_or(false)
                && matches_digest(&target, &receipt.imported_sha256[path]).unwrap_or(false)
            {
                let _ = fs::remove_file(&target);
            }
        }
        remove_created_directories(&destination, &receipt.created_directories);
    }
    // Only this call's private, exclusively created copies can remain in work.
    let _ = fs::remove_dir_all(&work);
    let import_receipt_path = result?;

    Ok(ImportedBundle {
        bundle_id: plan.bundle_id,
        bundle_type: plan.bundle_type,
        display_name: plan.display_name,
        source_app: plan.source_app,
        destination_path: destination,
        file_count: plan.file_count,
        total_bytes: plan.total_bytes,
        conflict_strategy,
        skipped_file_count: receipt.skipped_manifest_paths.len(),
        imported_manifest_paths: receipt.imported_manifest_paths.clone(),
        skipped_manifest_paths: receipt.skipped_manifest_paths.clone(),
        import_receipt_path,
        import_receipt: receipt,
    })
}

fn prepare_payload(
    source: &Path,
    temp: &Path,
    plan: &BundleImportPlan,
    strategy: BundleImportConflictStrategy,
    receipt: &mut BundleImportReceipt,
) -> NekoDropResult<()> {
    fs::create_dir(temp).map_err(|e| io_error(temp, e))?;
    receipt.created_directories.push(String::new());
    for file in &plan.files {
        if strategy == BundleImportConflictStrategy::SkipConflicts && file.destination_exists {
            receipt
                .skipped_manifest_paths
                .push(file.manifest_path.clone());
            continue;
        }
        let relative = payload_path(&file.manifest_path)?;
        let path = source.join(&file.manifest_path);
        let dest = temp.join(relative);
        ensure_parents(temp, relative, &mut receipt.created_directories)?;
        let mut input = regular_reader(&path).map_err(|e| io_error(&path, e))?;
        let mut output = create_private(&dest).map_err(|e| io_error(&dest, e))?;
        let bytes = io::copy(&mut input, &mut output).map_err(|e| io_error(&dest, e))?;
        drop(output);
        if bytes != file.size || !matches_digest(&dest, &file.sha256)? {
            return Err(NekoDropError::Storage(format!(
                "bundle changed during import: {}",
                file.manifest_path
            )));
        }
        receipt
            .imported_manifest_paths
            .push(file.manifest_path.clone());
        receipt
            .imported_sha256
            .insert(file.manifest_path.clone(), file.sha256.clone());
    }
    Ok(())
}

fn merge_without_replacing(
    temp: &Path,
    destination: &Path,
    receipt: &mut BundleImportReceipt,
    published: &mut Vec<String>,
) -> NekoDropResult<()> {
    receipt.created_directories.clear();
    if !directory(destination).map_err(|e| io_error(destination, e))? {
        return Err(NekoDropError::Storage(
            "bundle destination disappeared".into(),
        ));
    }
    for path in &receipt.imported_manifest_paths {
        let relative = payload_path(path)?;
        ensure_parents(destination, relative, &mut receipt.created_directories)?;
        let target = destination.join(relative);
        rename_new(&temp.join(relative), &target).map_err(|e| io_error(&target, e))?;
        published.push(path.clone());
    }
    Ok(())
}

fn unique_destination(root: &Path, id: &str, stamp: u128) -> NekoDropResult<PathBuf> {
    for name in std::iter::once(id.to_owned())
        .chain((2..=9999).map(|i| format!("{id}-{i}")))
        .chain(std::iter::once(format!("{id}-{stamp}")))
    {
        let path = root.join(name);
        if !entry_exists(&path)? {
            return Ok(path);
        }
    }
    Err(NekoDropError::Storage(
        "bundle import destination already exists".into(),
    ))
}

fn entry_exists(path: &Path) -> NekoDropResult<bool> {
    match fs::symlink_metadata(path) {
        Ok(_) => Ok(true),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(false),
        Err(e) => Err(io_error(path, e)),
    }
}

pub fn plan_staged_bundle_import(
    staged_bundle_root: &Path,
    import_root: &Path,
) -> NekoDropResult<BundleImportPlan> {
    let detected = detect_bundle_directory(staged_bundle_root)?.ok_or_else(|| {
        NekoDropError::Storage(format!(
            "staged bundle is missing bundle.json: {}",
            staged_bundle_root.display()
        ))
    })?;
    plan_for_detected(&detected, import_root)
}

impl StagedBundle {
    /// Compute conflicts from the validated snapshot already loaded by the list command.
    pub fn preview_import(&self, import_root: &Path) -> NekoDropResult<BundleImportPlan> {
        plan_for_detected(&self.detected, import_root)
    }
}

fn plan_for_detected(
    detected: &DetectedBundle,
    import_root: &Path,
) -> NekoDropResult<BundleImportPlan> {
    validate_bundle_id_for_staging(&detected.manifest.bundle_id)?;

    let destination_path = import_root.join(&detected.manifest.bundle_id);
    let import_allowed = detected.import_policy == BundleImportPolicy::ImportAllowed;
    let destination_exists = entry_exists(&destination_path)?;
    let files: Vec<BundleImportPlanFile> = detected
        .manifest
        .files
        .iter()
        .map(|file| {
            let relative = payload_path(&file.path)?;
            let parents = parents_exist(&destination_path, relative);
            let destination_path = destination_path.join(relative);
            // A regular-file parent is a conflict too. Rename remains available.
            let exists = match parents {
                Ok(true) => entry_exists(&destination_path)?,
                Ok(false) => false,
                Err(_) => true,
            };
            Ok(BundleImportPlanFile {
                manifest_path: file.path.clone(),
                size: file.size,
                sha256: file.sha256.clone(),
                destination_exists: exists,
                destination_path,
            })
        })
        .collect::<NekoDropResult<Vec<_>>>()?;
    let conflict_count = files.iter().filter(|file| file.destination_exists).count();
    let blocking_reason = if !import_allowed {
        Some("not_importable".to_string())
    } else if destination_exists {
        Some("destination_exists".to_string())
    } else if conflict_count > 0 {
        Some("destination_file_exists".to_string())
    } else {
        None
    };

    Ok(BundleImportPlan {
        bundle_id: detected.manifest.bundle_id.clone(),
        bundle_type: detected.manifest.bundle_type,
        display_name: detected.manifest.display_name.clone(),
        source_app: detected.manifest.source_app.clone(),
        destination_path,
        file_count: detected.manifest.summary.file_count,
        total_bytes: detected.manifest.summary.total_bytes,
        import_allowed,
        can_import_now: import_allowed && !destination_exists && conflict_count == 0,
        destination_exists,
        blocking_reason,
        files,
        conflict_count,
    })
}
