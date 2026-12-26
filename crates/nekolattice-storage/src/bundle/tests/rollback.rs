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
    let staged = stage_bundle_directory(&create_valid_bundle(&dir, false), &dir.join("staging")).unwrap();
    let imported = import_staged_bundle(&staged.staging_path, &dir.join("imports")).unwrap();
    let receipt = &imported.import_receipt;
    let original = fs::read(imported.destination_path.join("manifest.json")).unwrap();
    assert!(plan_bundle_import_rollback(receipt).unwrap().can_rollback_now);

    let edited = imported.destination_path.join("content.bin");
    fs::write(&edited, b"hello editor").unwrap();
    let plan = plan_bundle_import_rollback(receipt).unwrap();
    let result = rollback_bundle_import(receipt);

    assert_eq!(fs::read(&edited).ok().as_deref(), Some(&b"hello editor"[..]));
    assert_eq!(fs::read(imported.destination_path.join("manifest.json")).unwrap(), original);
    assert_eq!(plan.blocking_reason.as_deref(), Some("imported_file_modified"));
    assert!(!plan.can_rollback_now);
    assert!(result.unwrap_err().to_string().contains("imported_file_modified"));
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn rollback_preserves_unrelated_empty_directories_and_existing_destination() {
    let dir = unique_temp_dir("bundle-import-rollback-user-folders");
    let staged = stage_bundle_directory(&create_valid_bundle(&dir, false), &dir.join("staging")).unwrap();
    let imports = dir.join("imports");
    let existing = imports.join("bundle_1234567890");
    fs::create_dir_all(existing.join("notes/empty")).unwrap();
    let imported = import_staged_bundle_with_strategy(
        &staged.staging_path, &imports, BundleImportConflictStrategy::SkipConflicts,
    ).unwrap();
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
    let staged = stage_bundle_directory(&create_valid_bundle(&dir, false), &dir.join("staging")).unwrap();
    let root = dir.join("imports");
    let first = import_staged_bundle(&staged.staging_path, &root).unwrap();
    rollback_bundle_import(&first.import_receipt).unwrap();
    let next = import_staged_bundle(&staged.staging_path, &root).unwrap();
    assert_eq!(next.destination_path, first.destination_path);
    assert!(rollback_bundle_import(&first.import_receipt).is_err());
    assert_eq!(fs::read(next.destination_path.join("content.bin")).unwrap(), b"hello bundle");
    assert!(plan_bundle_import_rollback(&next.import_receipt).unwrap().can_rollback_now);
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn importing_preserves_existing_directory_with_legacy_temp_name() {
    let dir = unique_temp_dir("bundle-import-keep-user-files");
    let staged = stage_bundle_directory(&create_valid_bundle(&dir, false), &dir.join("staging")).unwrap();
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
