//! A rollback must match the recorded import, including all bytes and parent directories.
//! The desktop preview is advisory. Execution rechecks the files after moving them out
//! of the shared destination, before committing the receipt or deleting anything.
use std::{
    fs, io,
    path::{Path, PathBuf},
};

use nekolattice_core::{NekoDropError, NekoDropResult};

use super::paths::{
    directory, ensure_parents, io_error, parents_exist, payload_path, remove_created_directories,
    work_directory, IMPORT_WRITE,
};
use super::preview::Check;
use super::receipt::{consume_receipt, receipt_block, validate_bundle_import_receipt};
use super::types::{
    BundleImportReceipt, BundleImportRollbackPlan, BundleImportRollbackPlanFile,
    RolledBackBundleImport,
};
use crate::exclusive::{is_reparse_point, rename_new};

const UNSAFE: &str = "imported_file_unverified";
const MISSING: &str = "imported_file_missing";
const MODIFIED: &str = "imported_file_modified";

fn check_file(
    root: &Path,
    relative: &str,
    expected: Option<&String>,
    check: Check,
) -> Result<(), &'static str> {
    if !parents_exist(root, relative).map_err(|_| UNSAFE)? {
        return Err(MISSING);
    }
    let path = root.join(relative);
    let metadata = fs::symlink_metadata(&path).map_err(|e| {
        if e.kind() == io::ErrorKind::NotFound {
            MISSING
        } else {
            UNSAFE
        }
    })?;
    if !metadata.is_file() || is_reparse_point(&metadata) {
        return Err(UNSAFE);
    }
    if let Some(digest) = expected {
        if !check
            .matches(&path, &metadata, digest)
            .map_err(|_| UNSAFE)?
        {
            return Err(MODIFIED);
        }
    }
    Ok(())
}

pub fn plan_bundle_import_rollback(
    receipt: &BundleImportReceipt,
) -> NekoDropResult<BundleImportRollbackPlan> {
    inspect_rollback(receipt, Check::Listing)
}

fn inspect_rollback(
    receipt: &BundleImportReceipt,
    check: Check,
) -> NekoDropResult<BundleImportRollbackPlan> {
    validate_bundle_import_receipt(receipt)?;
    let destination = PathBuf::from(&receipt.destination_path);
    let root = destination.parent().expect("validated receipt destination");
    let mut blocked = receipt_block(root, receipt);
    if blocked.is_none() {
        blocked = match directory(&destination) {
            Ok(false) => Some("destination_missing"),
            Err(_) => Some(UNSAFE),
            Ok(true) if receipt.imported_manifest_paths.is_empty() => Some("no_imported_files"),
            Ok(true) => None,
        };
    }
    let mut files = Vec::with_capacity(receipt.imported_manifest_paths.len());
    for path in &receipt.imported_manifest_paths {
        let relative = payload_path(path)?;
        let already_removed = blocked == Some("already_rolled_back");
        let exists = if already_removed || blocked == Some("destination_missing") {
            false
        } else {
            let digest = if blocked.is_none() {
                receipt.imported_sha256.get(path)
            } else {
                None
            };
            match check_file(&destination, relative, digest, check) {
                Ok(()) => true,
                Err(reason) => {
                    blocked.get_or_insert(reason);
                    reason != MISSING
                }
            }
        };
        files.push(BundleImportRollbackPlanFile {
            manifest_path: path.clone(),
            destination_path: destination.join(relative),
            exists,
        });
    }
    Ok(BundleImportRollbackPlan {
        bundle_id: receipt.bundle_id.clone(),
        destination_path: destination,
        can_rollback_now: blocked.is_none(),
        blocking_reason: blocked.map(str::to_owned),
        files,
    })
}

fn blocked(reason: &str) -> NekoDropError {
    NekoDropError::Storage(format!("bundle import rollback is blocked: {reason}"))
}

pub fn rollback_bundle_import(
    receipt: &BundleImportReceipt,
) -> NekoDropResult<RolledBackBundleImport> {
    let _writer = IMPORT_WRITE
        .lock()
        .unwrap_or_else(|poison| poison.into_inner());
    let plan = inspect_rollback(receipt, Check::Full)?;
    if let Some(reason) = plan.blocking_reason {
        return Err(blocked(&reason));
    }

    let destination = &plan.destination_path;
    let root = destination.parent().expect("validated receipt destination");
    let private = work_directory(root, "rollback")?;
    let mut moved = Vec::new();
    let mut directories = Vec::new();
    let result = (|| {
        for file in &plan.files {
            let relative = payload_path(&file.manifest_path)?;
            if !parents_exist(destination, relative).unwrap_or(false) {
                return Err(blocked(UNSAFE));
            }
            ensure_parents(&private, relative, &mut directories)?;
            let target = private.join(relative);
            rename_new(&file.destination_path, &target).map_err(|_| blocked(UNSAFE))?;
            moved.push(relative);
        }
        for (relative, file) in moved.iter().zip(&plan.files) {
            check_file(
                &private,
                relative,
                receipt.imported_sha256.get(&file.manifest_path),
                Check::Full,
            )
            .map_err(blocked)?;
        }
        if let Some(reason) = receipt_block(root, receipt) {
            return Err(blocked(reason));
        }
        consume_receipt(root, receipt)
    })();

    if let Err(error) = result {
        // Do not replace a concurrent writer. Retain any file that cannot be returned.
        let mut retained = false;
        for relative in moved.iter().rev() {
            if !parents_exist(destination, relative).unwrap_or(false)
                || rename_new(&private.join(relative), &destination.join(relative)).is_err()
            {
                retained = true;
            }
        }
        if retained {
            return Err(NekoDropError::Storage(format!(
                "bundle rollback interrupted, recover files from {}: {error}",
                private.display()
            )));
        }
        remove_created_directories(&private, &directories);
        let _ = fs::remove_dir(&private);
        return Err(error);
    }

    // The commit above consumed this receipt even if the same paths reappear.
    for relative in &moved {
        let path = private.join(relative);
        fs::remove_file(&path).map_err(|e| io_error(&path, e))?;
    }
    remove_created_directories(&private, &directories);
    let _ = fs::remove_dir(&private);
    remove_created_directories(destination, &receipt.created_directories);
    Ok(RolledBackBundleImport {
        bundle_id: plan.bundle_id,
        destination_path: plan.destination_path,
        removed_file_count: receipt.imported_manifest_paths.len(),
        removed_manifest_paths: receipt.imported_manifest_paths.clone(),
    })
}
