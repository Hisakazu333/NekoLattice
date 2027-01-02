// 行为：回滚计划在导入文件缺失时阻塞、回滚只删除本次导入的文件、
// 计划不安全时拒绝执行且不动现有文件。
use std::fs;

use crate::bundle::{
    import_staged_bundle, import_staged_bundle_with_strategy, plan_bundle_import_rollback,
    rollback_bundle_import, stage_bundle_directory, BundleImportConflictStrategy,
};

use super::fixtures::{create_valid_bundle, unique_temp_dir};

#[test]
fn rollback_plan_blocks_when_imported_file_is_missing() {
    let dir = unique_temp_dir("bundle-import-rollback-plan-missing");
    let source = create_valid_bundle(&dir, false);
    let staging_root = dir.join("staging");
    let import_root = dir.join("imports");
    let staged = stage_bundle_directory(&source, &staging_root).unwrap();
    let imported = import_staged_bundle(&staged.staging_path, &import_root).unwrap();
    fs::remove_file(imported.destination_path.join("content.bin")).unwrap();

    let rollback = plan_bundle_import_rollback(&imported.import_receipt).unwrap();

    assert!(!rollback.can_rollback_now);
    assert_eq!(
        rollback.blocking_reason.as_deref(),
        Some("imported_file_missing")
    );
    assert!(rollback
        .files
        .iter()
        .any(|file| file.manifest_path == "files/content.bin" && !file.exists));

    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn rollback_rechecks_same_size_edits_after_preview_before_removing_any_file() {
    let dir = unique_temp_dir("bundle-import-rollback-edited");
    let staged =
        stage_bundle_directory(&create_valid_bundle(&dir, false), &dir.join("staging")).unwrap();
    let imported = import_staged_bundle(&staged.staging_path, &dir.join("imports")).unwrap();
    let receipt = &imported.import_receipt;
    let original = fs::read(imported.destination_path.join("manifest.json")).unwrap();
    assert!(
        plan_bundle_import_rollback(receipt)
            .unwrap()
            .can_rollback_now
    );

    let edited = imported.destination_path.join("content.bin");
    fs::write(&edited, b"hello editor").unwrap();
    let plan = plan_bundle_import_rollback(receipt).unwrap();
    let result = rollback_bundle_import(receipt);

    assert_eq!(
        fs::read(&edited).ok().as_deref(),
        Some(&b"hello editor"[..])
    );
    assert_eq!(
        fs::read(imported.destination_path.join("manifest.json")).unwrap(),
        original
    );
    assert_eq!(
        plan.blocking_reason.as_deref(),
        Some("imported_file_modified")
    );
    assert!(!plan.can_rollback_now);
    assert!(result
        .unwrap_err()
        .to_string()
        .contains("imported_file_modified"));
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn rollback_preserves_unrelated_empty_directories_and_existing_destination() {
    let dir = unique_temp_dir("bundle-import-rollback-user-folders");
    let staged =
        stage_bundle_directory(&create_valid_bundle(&dir, false), &dir.join("staging")).unwrap();
    let imports = dir.join("imports");
    let existing = imports.join("bundle_1234567890");
    fs::create_dir_all(existing.join("notes/empty")).unwrap();
    let imported = import_staged_bundle_with_strategy(
        &staged.staging_path,
        &imports,
        BundleImportConflictStrategy::SkipConflicts,
    )
    .unwrap();
    fs::create_dir(existing.join("later")).unwrap();
    rollback_bundle_import(&imported.import_receipt).unwrap();
    assert!(existing.join("notes/empty").is_dir());
    assert!(existing.join("later").is_dir());
    assert!(!existing.join("manifest.json").exists());
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn rollback_receipt_cannot_be_replayed_against_a_later_import_at_the_same_path() {
    let dir = unique_temp_dir("bundle-import-rollback-replay");
    let staged =
        stage_bundle_directory(&create_valid_bundle(&dir, false), &dir.join("staging")).unwrap();
    let root = dir.join("imports");
    let first = import_staged_bundle(&staged.staging_path, &root).unwrap();
    rollback_bundle_import(&first.import_receipt).unwrap();
    let next = import_staged_bundle(&staged.staging_path, &root).unwrap();
    assert_eq!(next.destination_path, first.destination_path);
    assert!(rollback_bundle_import(&first.import_receipt).is_err());
    assert_eq!(
        fs::read(next.destination_path.join("content.bin")).unwrap(),
        b"hello bundle"
    );
    assert!(
        plan_bundle_import_rollback(&next.import_receipt)
            .unwrap()
            .can_rollback_now
    );
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn importing_preserves_existing_directory_with_legacy_temp_name() {
    let dir = unique_temp_dir("bundle-import-keep-user-files");
    let staged =
        stage_bundle_directory(&create_valid_bundle(&dir, false), &dir.join("staging")).unwrap();
    let imports = dir.join("imports");
    let existing = imports.join("bundle_1234567890.importing");
    fs::create_dir_all(&existing).unwrap();
    fs::write(existing.join("notes.txt"), b"user data").unwrap();
    let imported = import_staged_bundle(&staged.staging_path, &imports).unwrap();
    assert!(imported.destination_path.join("manifest.json").is_file());
    assert_eq!(fs::read(existing.join("notes.txt")).unwrap(), b"user data");
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn rollback_bundle_import_removes_only_imported_files() {
    let dir = unique_temp_dir("bundle-import-rollback-execute");
    let source = create_valid_bundle(&dir, false);
    let staging_root = dir.join("staging");
    let import_root = dir.join("imports");
    let staged = stage_bundle_directory(&source, &staging_root).unwrap();
    fs::create_dir_all(import_root.join("bundle_1234567890")).unwrap();
    fs::write(
        import_root.join("bundle_1234567890").join("content.bin"),
        b"existing",
    )
    .unwrap();
    let imported = import_staged_bundle_with_strategy(
        &staged.staging_path,
        &import_root,
        BundleImportConflictStrategy::SkipConflicts,
    )
    .unwrap();

    let rolled_back = rollback_bundle_import(&imported.import_receipt).unwrap();

    assert_eq!(rolled_back.bundle_id, "bundle_1234567890");
    assert_eq!(rolled_back.removed_file_count, 1);
    assert_eq!(
        rolled_back.removed_manifest_paths,
        vec!["files/manifest.json"]
    );
    assert!(!imported.destination_path.join("manifest.json").exists());
    assert_eq!(
        fs::read(imported.destination_path.join("content.bin")).unwrap(),
        b"existing"
    );
    assert!(
        !plan_bundle_import_rollback(&imported.import_receipt)
            .unwrap()
            .can_rollback_now
    );

    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn rollback_bundle_import_blocks_when_plan_is_not_safe() {
    let dir = unique_temp_dir("bundle-import-rollback-blocked");
    let source = create_valid_bundle(&dir, false);
    let staging_root = dir.join("staging");
    let import_root = dir.join("imports");
    let staged = stage_bundle_directory(&source, &staging_root).unwrap();
    let imported = import_staged_bundle(&staged.staging_path, &import_root).unwrap();
    fs::remove_file(imported.destination_path.join("content.bin")).unwrap();

    let error = rollback_bundle_import(&imported.import_receipt).unwrap_err();

    assert!(error.to_string().contains("imported_file_missing"));
    assert!(imported.destination_path.join("manifest.json").exists());

    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn old_receipts_remain_readable_without_guessing_the_original_file_hash() {
    use crate::bundle::{list_bundle_import_receipts, BUNDLE_IMPORT_RECEIPT_SCHEMA_V1};
    let dir = unique_temp_dir("bundle-legacy-receipt");
    let imports = dir.join("imports");
    let imported = import_staged_bundle(&create_valid_bundle(&dir, false), &imports).unwrap();
    let mut json = serde_json::to_value(&imported.import_receipt).unwrap();
    json["schema"] = BUNDLE_IMPORT_RECEIPT_SCHEMA_V1.into();
    for field in ["imported_sha256", "created_directories", "total_bytes"] {
        json.as_object_mut().unwrap().remove(field);
    }
    super::fixtures::write_json(&imported.import_receipt_path, &json);
    let receipts = list_bundle_import_receipts(&imports).unwrap();
    assert_eq!(receipts.len(), 1);
    let plan = plan_bundle_import_rollback(&receipts[0]).unwrap();
    assert_eq!(plan.blocking_reason.as_deref(), Some("receipt_unverified"));
    assert!(!plan.can_rollback_now);
    assert!(rollback_bundle_import(&receipts[0]).is_err());
    assert_eq!(
        fs::read(imported.destination_path.join("content.bin")).unwrap(),
        b"hello bundle"
    );
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn skip_all_is_not_a_successful_rollback() {
    let dir = unique_temp_dir("bundle-rollback-skip-all");
    let imports = dir.join("imports");
    let source = create_valid_bundle(&dir, false);
    let first = import_staged_bundle(&source, &imports).unwrap();
    let other = import_staged_bundle_with_strategy(
        &source,
        &imports,
        BundleImportConflictStrategy::SkipConflicts,
    )
    .unwrap();
    assert_eq!(other.skipped_file_count, 2);
    assert!(other.import_receipt.imported_sha256.is_empty());
    assert!(other.import_receipt.created_directories.is_empty());
    assert!(other.import_receipt.imported_at_ms > first.import_receipt.imported_at_ms);
    let plan = plan_bundle_import_rollback(&other.import_receipt).unwrap();
    assert_eq!(plan.blocking_reason.as_deref(), Some("no_imported_files"));
    assert!(rollback_bundle_import(&other.import_receipt).is_err());
    assert!(first.destination_path.join("content.bin").is_file());
    fs::remove_dir_all(dir).unwrap();
}

fn nested_bundle(dir: &std::path::Path) -> std::path::PathBuf {
    use super::fixtures::{valid_bundle_checksums, valid_bundle_manifest, write_json};
    let root = create_valid_bundle(dir, false);
    let original = "files/content.bin";
    let relative = "files/books/chapters/content.bin";
    let mut manifest = valid_bundle_manifest();
    let mut checksums = valid_bundle_checksums();
    let digest = checksums.files.remove(original).unwrap();
    checksums.files.insert(relative.into(), digest);
    manifest
        .files
        .iter_mut()
        .find(|file| file.path == original)
        .unwrap()
        .path = relative.into();
    fs::create_dir_all(root.join("files/books/chapters")).unwrap();
    fs::rename(root.join(original), root.join(relative)).unwrap();
    write_json(root.join("bundle.json"), &manifest);
    write_json(root.join("checksums.json"), &checksums);
    root
}

#[test]
fn rollback_prunes_only_the_directories_created_for_nested_payloads() {
    let dir = unique_temp_dir("bundle-rollback-nested");
    let imports = dir.join("imports");
    let existing = imports.join("bundle_1234567890/books");
    fs::create_dir_all(&existing).unwrap();
    let imported = import_staged_bundle_with_strategy(
        &nested_bundle(&dir),
        &imports,
        BundleImportConflictStrategy::SkipConflicts,
    )
    .unwrap();
    assert_eq!(
        imported.import_receipt.created_directories,
        ["books/chapters"]
    );
    rollback_bundle_import(&imported.import_receipt).unwrap();
    assert!(!existing.join("chapters").exists());
    assert!(existing.is_dir());
    fs::remove_dir_all(dir).unwrap();
}

#[cfg(unix)]
#[test]
fn a_linked_parent_is_never_used_for_import_or_rollback() {
    use std::os::unix::fs::symlink;
    let dir = unique_temp_dir("bundle-rollback-parent");
    let imports = dir.join("imports");
    let source = nested_bundle(&dir);
    let imported = import_staged_bundle(&source, &imports).unwrap();
    let dest = imported.destination_path;
    let outside = dir.join("other");
    fs::rename(dest.join("books"), &outside).unwrap();
    symlink(&outside, dest.join("books")).unwrap();
    let plan = plan_bundle_import_rollback(&imported.import_receipt).unwrap();
    assert_eq!(
        plan.blocking_reason.as_deref(),
        Some("imported_file_unverified")
    );
    assert!(rollback_bundle_import(&imported.import_receipt).is_err());
    assert!(dest.join("manifest.json").is_file());
    let file = outside.join("chapters/content.bin");
    assert_eq!(fs::read(&file).unwrap(), b"hello bundle");
    fs::remove_file(&file).unwrap();
    let skipped = import_staged_bundle_with_strategy(
        &source,
        &imports,
        BundleImportConflictStrategy::SkipConflicts,
    )
    .unwrap();
    assert_eq!(skipped.skipped_file_count, 2);
    assert!(!file.exists());
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn changing_a_receipt_or_losing_it_invalidates_the_preview() {
    let dir = unique_temp_dir("bundle-rollback-invalid-receipt");
    let imported =
        import_staged_bundle(&create_valid_bundle(&dir, false), &dir.join("imports")).unwrap();
    let receipt = &imported.import_receipt;
    for bad_path in [
        "files/../content.bin",
        "files//file",
        "files/./file",
        "files/C:/file",
        "files/f\\ile",
    ] {
        let mut changed = receipt.clone();
        changed.imported_manifest_paths[0] = bad_path.into();
        assert!(plan_bundle_import_rollback(&changed).is_err());
    }
    let mut changed = receipt.clone();
    changed.created_directories.push("unrelated".into());
    assert!(rollback_bundle_import(&changed).is_err());
    let mut incomplete = receipt.clone();
    incomplete.imported_sha256.clear();
    assert!(plan_bundle_import_rollback(&incomplete).is_err());
    fs::remove_file(&imported.import_receipt_path).unwrap();
    assert!(rollback_bundle_import(receipt)
        .unwrap_err()
        .to_string()
        .contains("receipt_unverified"));
    assert!(imported.destination_path.join("manifest.json").exists());
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn repeated_directory_refreshes_skip_unchanged_payloads_but_execution_reads_them_again() {
    use crate::bundle::{list_staged_bundles, prune_staged_bundles_older_than};
    use crate::checksum::FILE_HASHES;
    use std::time::SystemTime;

    let dir = unique_temp_dir("bundle-preview-io");
    let staging = dir.join("staging");
    let staged = stage_bundle_directory(&create_valid_bundle(&dir, false), &staging).unwrap();
    let imported = import_staged_bundle(&staged.staging_path, &dir.join("imports")).unwrap();
    let receipt = &imported.import_receipt;
    // This test measures reuse of settled files, outside the write-time window.
    {
        use super::fixtures::set_modified_time;
        let settled = SystemTime::UNIX_EPOCH + std::time::Duration::from_secs(946_684_800);
        for file in ["manifest.json", "content.bin"] {
            set_modified_time(&staged.staging_path.join("files").join(file), settled);
            set_modified_time(&imported.destination_path.join(file), settled);
        }
    }
    let refresh = || {
        assert!(
            prune_staged_bundles_older_than(&staging, SystemTime::UNIX_EPOCH)
                .unwrap()
                .is_empty()
        );
        assert_eq!(list_staged_bundles(&staging).unwrap().len(), 1);
        assert!(
            plan_bundle_import_rollback(receipt)
                .unwrap()
                .can_rollback_now
        );
    };
    refresh();
    let reads = FILE_HASHES.get();
    refresh();
    assert_eq!(FILE_HASHES.get() - reads, 0);
    rollback_bundle_import(receipt).unwrap();
    assert!(FILE_HASHES.get() - reads >= receipt.imported_manifest_paths.len() * 2);
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn a_broken_rollback_marker_does_not_mean_the_files_were_removed() {
    let dir = unique_temp_dir("bundle-corrupt-marker");
    let source = create_valid_bundle(&dir, false);
    let imported = import_staged_bundle(&source, &dir.join("imports")).unwrap();
    let marker = imported.import_receipt_path.with_extension("rolled-back");
    fs::write(&marker, b"interrupted").unwrap();

    let plan = plan_bundle_import_rollback(&imported.import_receipt).unwrap();
    assert!(!plan.can_rollback_now);
    assert_eq!(plan.blocking_reason.as_deref(), Some("receipt_unverified"));
    assert!(rollback_bundle_import(&imported.import_receipt).is_err());
    assert_eq!(
        fs::read(imported.destination_path.join("content.bin")).unwrap(),
        b"hello bundle"
    );
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn a_rounded_write_time_cannot_mask_a_same_size_edit() {
    use super::fixtures::set_modified_time;
    use crate::checksum::FILE_HASHES;
    use std::time::{Duration, SystemTime};
    let dir = unique_temp_dir("bundle-rounded-write");
    let staged =
        stage_bundle_directory(&create_valid_bundle(&dir, false), &dir.join("staging")).unwrap();
    let imported = import_staged_bundle(&staged.staging_path, &dir.join("imports")).unwrap();
    let receipt = &imported.import_receipt;
    let file = imported.destination_path.join("content.bin");
    // Keep the other file cacheable so a rehash must come from content.bin.
    set_modified_time(
        &imported.destination_path.join("manifest.json"),
        SystemTime::UNIX_EPOCH + Duration::from_secs(946_684_800),
    );
    // Simulate two writes stamped at the same upcoming clock boundary.
    let tick = SystemTime::now() + Duration::from_secs(30);
    set_modified_time(&file, tick);
    assert!(
        plan_bundle_import_rollback(receipt)
            .unwrap()
            .can_rollback_now
    );
    // Two writes can share both mtime and ctime. Verify a refresh reads
    // the bytes even if the host would advance ctime on the next write.
    let reads = FILE_HASHES.get();
    assert!(
        plan_bundle_import_rollback(receipt)
            .unwrap()
            .can_rollback_now
    );
    assert!(FILE_HASHES.get() > reads);

    fs::write(&file, b"hello editor").unwrap();
    set_modified_time(&file, tick);
    assert_eq!(
        plan_bundle_import_rollback(receipt)
            .unwrap()
            .blocking_reason
            .as_deref(),
        Some("imported_file_modified")
    );
    assert!(rollback_bundle_import(receipt).is_err());
    assert_eq!(fs::read(file).unwrap(), b"hello editor");
    fs::remove_dir_all(dir).unwrap();
}
