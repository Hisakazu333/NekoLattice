//! Staged bundle DTO, import, delete and prune tests.

use super::fixtures::*;
use super::*;

#[test]
fn packing_the_same_folder_twice_keeps_both_queued_copies() {
    let dir = unique_bundle_temp_dir("desktop-bundle-snapshots");
    let staging_root = dir.join("bundle_staging");
    let source = dir.join("source");
    fs::create_dir_all(&source).unwrap();
    fs::create_dir_all(&staging_root).unwrap();
    fs::write(source.join("design.txt"), "v1").unwrap();
    assert!(bundles::check_manual_bundle_source(&source, &staging_root).is_ok());
    assert!(bundles::check_manual_bundle_source(&dir, &staging_root).is_err());
    assert!(
        bundles::check_manual_bundle_source(&source.join("design.txt"), &staging_root).is_err()
    );
    let pack = || {
        create_manual_bundle_directory(ManualBundleCreateRequest {
            source_path: source.clone(),
            output_root: staging_root.clone(),
            bundle_id: manual_bundle_id("同名资料包", &BundleType::Workspace).unwrap(),
            bundle_type: BundleType::Workspace,
            display_name: "同名资料包".to_string(),
            source_app: "Studio".to_string(),
            sender: BundleSender {
                device_id: "test-device".into(),
                device_name: "Studio".into(),
                fingerprint: "ff".repeat(32),
            },
            created_at: current_utc_timestamp(),
            permissions: Some(manual_bundle_permissions(&BundleType::Workspace)),
        })
        .unwrap()
        .staging_path
    };
    let first = pack();
    fs::write(source.join("design.txt"), "v2").unwrap();
    let second = pack();
    assert_ne!(first, second);
    assert_eq!(
        fs::read_to_string(first.join("files/design.txt")).unwrap(),
        "v1"
    );
    assert_eq!(
        fs::read_to_string(second.join("files/design.txt")).unwrap(),
        "v2"
    );
    fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn staged_bundle_dto_marks_saved_status() {
    let dir = unique_bundle_temp_dir("desktop-bundle-list");
    let staging_root = dir.join("bundle_staging");
    let import_root = dir.join("bundle_imports");
    let bundle_root = create_desktop_test_bundle(&dir, "source", "bundle_1234567890");
    nekolattice_storage::stage_bundle_directory(&bundle_root, &staging_root).unwrap();

    let bundles = list_staged_bundle_dtos_at(&staging_root, &import_root).unwrap();

    assert_eq!(bundles.len(), 1);
    assert_eq!(bundles[0].bundle_id, "bundle_1234567890");
    assert_eq!(bundles[0].staging_status, "saved");
    assert!(bundles[0].can_import_now);
    assert!(!bundles[0].has_import_receipt);
    assert!(!bundles[0].can_request_rollback);
    assert!(!bundles[0].import_conflict);
    assert_eq!(
        bundles[0].import_destination.as_deref(),
        Some(
            import_root
                .join("bundle_1234567890")
                .to_string_lossy()
                .as_ref()
        )
    );
    assert_eq!(bundles[0].import_conflict_count, 0);
    assert_eq!(bundles[0].import_plan_files.len(), 2);
    assert_eq!(
        bundles[0].import_plan_files[0].manifest_path,
        "files/manifest.json"
    );
    assert!(bundles[0]
        .import_plan_files
        .iter()
        .all(|file| !file.destination_exists));

    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn staged_bundle_dto_marks_import_destination_conflict() {
    let dir = unique_bundle_temp_dir("desktop-bundle-list-conflict");
    let staging_root = dir.join("bundle_staging");
    let import_root = dir.join("bundle_imports");
    let bundle_root = create_desktop_test_bundle(&dir, "source", "bundle_1234567890");
    nekolattice_storage::stage_bundle_directory(&bundle_root, &staging_root).unwrap();
    fs::create_dir_all(import_root.join("bundle_1234567890")).unwrap();

    let bundles = list_staged_bundle_dtos_at(&staging_root, &import_root).unwrap();

    assert_eq!(bundles.len(), 1);
    assert_eq!(bundles[0].bundle_id, "bundle_1234567890");
    assert!(!bundles[0].can_import_now);
    assert!(bundles[0].import_conflict);
    assert_eq!(
        bundles[0].import_blocking_reason.as_deref(),
        Some("destination_exists")
    );
    assert_eq!(bundles[0].import_conflict_count, 0);
    assert_eq!(bundles[0].import_plan_files.len(), 2);
    assert!(bundles[0]
        .import_plan_files
        .iter()
        .all(|file| !file.destination_exists));

    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn staged_bundle_dto_includes_conflicting_import_files() {
    let dir = unique_bundle_temp_dir("desktop-bundle-list-file-conflict");
    let staging_root = dir.join("bundle_staging");
    let import_root = dir.join("bundle_imports");
    let bundle_root = create_desktop_test_bundle(&dir, "source", "bundle_1234567890");
    nekolattice_storage::stage_bundle_directory(&bundle_root, &staging_root).unwrap();
    fs::create_dir_all(import_root.join("bundle_1234567890")).unwrap();
    fs::write(
        import_root.join("bundle_1234567890").join("content.bin"),
        b"existing",
    )
    .unwrap();

    let bundles = list_staged_bundle_dtos_at(&staging_root, &import_root).unwrap();

    assert_eq!(bundles.len(), 1);
    assert!(!bundles[0].can_import_now);
    assert!(bundles[0].import_conflict);
    assert_eq!(bundles[0].import_conflict_count, 1);
    assert_eq!(bundles[0].import_plan_files.len(), 2);
    let conflicted = bundles[0]
        .import_plan_files
        .iter()
        .find(|file| file.destination_exists)
        .expect("one planned import file should conflict");
    assert_eq!(conflicted.manifest_path, "files/content.bin");

    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn import_staged_bundle_at_marks_bundle_imported() {
    let dir = unique_bundle_temp_dir("desktop-bundle-import");
    let staging_root = dir.join("bundle_staging");
    let import_root = dir.join("bundle_imports");
    let bundle_root = create_desktop_test_bundle(&dir, "source", "bundle_1234567890");
    nekolattice_storage::stage_bundle_directory(&bundle_root, &staging_root).unwrap();

    let imported =
        import_staged_bundle_at(&staging_root, &import_root, "bundle_1234567890").unwrap();

    assert_eq!(imported.bundle_id, "bundle_1234567890");
    assert_eq!(imported.staging_status, "imported");
    assert!(!imported.can_import_now);
    assert!(imported.has_import_receipt);
    assert!(imported.can_request_rollback);
    assert_eq!(
        imported.import_path.as_deref(),
        Some(
            import_root
                .join("bundle_1234567890")
                .to_string_lossy()
                .as_ref()
        )
    );
    assert!(import_root
        .join("bundle_1234567890")
        .join("content.bin")
        .is_file());

    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn staged_bundle_dto_keeps_imported_status_after_refresh() {
    let dir = unique_bundle_temp_dir("desktop-bundle-imported-refresh");
    let staging_root = dir.join("bundle_staging");
    let import_root = dir.join("bundle_imports");
    let bundle_root = create_desktop_test_bundle(&dir, "source", "bundle_1234567890");
    nekolattice_storage::stage_bundle_directory(&bundle_root, &staging_root).unwrap();
    import_staged_bundle_at(&staging_root, &import_root, "bundle_1234567890").unwrap();

    let bundles = list_staged_bundle_dtos_at(&staging_root, &import_root).unwrap();

    assert_eq!(bundles.len(), 1);
    assert_eq!(bundles[0].bundle_id, "bundle_1234567890");
    assert_eq!(bundles[0].staging_status, "imported");
    assert!(bundles[0].can_rollback_now);
    assert!(bundles[0].has_import_receipt);
    assert!(bundles[0].can_request_rollback);
    assert_eq!(bundles[0].rollback_file_count, 2);
    assert!(bundles[0].import_receipt_path.is_none());

    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn import_staged_bundle_at_rejects_unsafe_bundle_id() {
    let dir = unique_bundle_temp_dir("desktop-bundle-import-unsafe");
    let staging_root = dir.join("bundle_staging");
    let import_root = dir.join("bundle_imports");

    let error = import_staged_bundle_at(&staging_root, &import_root, "../bundle").unwrap_err();

    assert!(error.contains("bundle_id"));

    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn delete_staged_bundle_at_removes_saved_bundle() {
    let dir = unique_bundle_temp_dir("desktop-bundle-delete");
    let staging_root = dir.join("bundle_staging");
    let bundle_root = create_desktop_test_bundle(&dir, "source", "bundle_1234567890");
    nekolattice_storage::stage_bundle_directory(&bundle_root, &staging_root).unwrap();

    let removed = delete_staged_bundle_at(&staging_root, "bundle_1234567890").unwrap();

    assert!(removed);
    assert!(!staging_root.join("bundle_1234567890").exists());
    assert!(!delete_staged_bundle_at(&staging_root, "bundle_1234567890").unwrap());

    let staged = nekolattice_storage::stage_bundle_directory(&bundle_root, &staging_root).unwrap();
    let note = staged.staging_path.join("note");
    fs::write(&note, b"keep").unwrap();
    let error = delete_staged_bundle_at(&staging_root, "bundle_1234567890").unwrap_err();
    assert_eq!(error, "暂存内容已变化，未删除文件");
    assert!(note.is_file());

    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn prune_staged_bundle_dtos_at_removes_expired_bundles() {
    let dir = unique_bundle_temp_dir("desktop-bundle-prune");
    let staging_root = dir.join("bundle_staging");
    let import_root = dir.join("bundle_imports");
    let expired_root = create_desktop_test_bundle(&dir, "expired", "bundle_expired");
    let fresh_root = create_desktop_test_bundle(&dir, "fresh", "bundle_fresh");
    nekolattice_storage::stage_bundle_directory(&expired_root, &staging_root).unwrap();
    let cutoff = std::time::SystemTime::now();
    nekolattice_storage::stage_bundle_directory(&fresh_root, &staging_root).unwrap();

    let pruned = prune_staged_bundle_dtos_at(&staging_root, cutoff).unwrap();

    assert_eq!(pruned, vec!["bundle_expired"]);
    let remaining = list_staged_bundle_dtos_at(&staging_root, &import_root).unwrap();
    assert_eq!(remaining.len(), 1);
    assert_eq!(remaining[0].bundle_id, "bundle_fresh");

    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn missing_payload_is_not_a_successful_rollback() {
    let dir = unique_bundle_temp_dir("desktop-bundle-missing-file");
    let staging = dir.join("staging");
    let imports = dir.join("imports");
    let id = "bundle_1234567890";
    create_desktop_test_bundle(&staging, id, id);
    import_staged_bundle_at(&staging, &imports, id).unwrap();
    fs::remove_file(imports.join(id).join("content.bin")).unwrap();
    let rows = list_staged_bundle_dtos_at(&staging, &imports).unwrap();
    assert_eq!(rows[0].staging_status, "imported");
    assert_eq!(rows[0].rolled_back_file_count, 0);
    assert_eq!(
        rows[0].rollback_blocking_reason.as_deref(),
        Some("imported_file_missing")
    );
    assert!(!rows[0].can_request_rollback);
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn an_import_stays_visible_in_settings_after_the_staging_copy_expires() {
    let dir = unique_bundle_temp_dir("desktop-bundle-import-only");
    let staging = dir.join("staging");
    let imports = dir.join("imports");
    let id = "bundle_1234567890";
    create_desktop_test_bundle(&staging, id, id);
    let imported = import_staged_bundle_at(&staging, &imports, id).unwrap();
    prune_staged_bundle_dtos_at(&staging, SystemTime::now() + Duration::from_secs(5)).unwrap();
    assert!(!staging.join(id).exists());
    let rows = list_staged_bundle_dtos_at(&staging, &imports).unwrap();
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].bundle_id, id);
    assert!(rows[0].staging_path.is_empty());
    assert_eq!(rows[0].total_bytes, imported.total_bytes);
    assert!(rows[0].can_request_rollback);
    fs::remove_dir_all(dir).unwrap();
}
