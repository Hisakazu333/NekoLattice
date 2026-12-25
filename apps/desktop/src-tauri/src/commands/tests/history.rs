//! Text-copy contracts for old and new desktop history records.
use super::*;

fn with_text_file(run: impl FnOnce(TransferHistoryRecord)) {
    let dir = fixtures::unique_bundle_temp_dir("received-text");
    let path = dir.join("snippet.txt");
    std::fs::write(&path, "NekoLattice · 你好").unwrap();
    let mut record = new_transfer_history_record(
        "receive-test".into(),
        "receive",
        "completed",
        "snippet.txt",
        1,
        20,
        20,
        1,
    );
    record.received_paths.push(path.display().to_string());
    run(record);
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn structured_selection_preserves_path_boundaries_and_legacy_input() {
    with_text_file(|record| {
        let first = &record.received_paths[0];
        let original = PathBuf::from(first);
        let other = original.with_file_name("second.txt");
        fs::write(&other, "other").unwrap();
        let legacy = format!("{}\n{}", first, other.display());
        let result = super::super::send::selected_send_paths(None, Some(legacy.clone())).unwrap();
        assert_eq!(result, vec![original.clone(), other]);
        assert!(super::super::send::selected_send_paths(Some(vec![]), Some(legacy)).is_err());
        #[cfg(unix)]
        {
            let trailing = original.with_file_name("name.txt ");
            fs::write(&trailing, "unsafe on Windows").unwrap();
            let paths = vec![trailing.display().to_string()];
            assert!(super::super::send::selected_send_paths(Some(paths), None).is_err());
            let unusual = original.with_file_name("file\nname'.txt");
            fs::write(&unusual, "one file").unwrap();
            let paths = vec![unusual.display().to_string()];
            let result = super::super::send::selected_send_paths(Some(paths), None).unwrap();
            assert_eq!(result, vec![unusual]);
        }
    });
}

#[test]
fn opening_a_transfer_only_targets_the_containing_folder() {
    with_text_file(|mut record| {
        let file = PathBuf::from(&record.received_paths[0]);
        let folder = file.parent().unwrap();
        assert_eq!(
            super::super::send::transfer_directory(&record).unwrap(),
            folder
        );
        fs::remove_file(&file).unwrap();
        assert_eq!(
            super::super::send::transfer_directory(&record).unwrap(),
            folder
        );
        record.received_paths.clear();
        record.direction = "send".into();
        record.source_paths.push(file.display().to_string());
        assert_eq!(
            super::super::send::transfer_directory(&record).unwrap(),
            folder
        );
        record.source_paths.clear();
        assert!(super::super::send::transfer_directory(&record).is_err());
    });
}

#[cfg(unix)]
#[test]
fn read_received_text_does_not_follow_replaced_links() {
    with_text_file(|mut record| {
        let file = PathBuf::from(&record.received_paths[0]);
        let link = file.with_file_name("link.txt");
        std::os::unix::fs::symlink(&file, &link).unwrap();
        record.received_paths[0] = link.display().to_string();
        assert!(read_received_text_from_record(&record).is_err());
    });
}

#[test]
fn read_received_text_accepts_current_and_legacy_success_labels() {
    with_text_file(|mut record| {
        for status in ["completed", "done", "succeeded"] {
            record.status = status.into();
            assert_eq!(
                read_received_text_from_record(&record).unwrap(),
                "NekoLattice · 你好"
            );
        }
    });
}

#[test]
fn read_received_text_rejects_unsuccessful_and_outgoing_records() {
    with_text_file(|mut record| {
        for status in ["failed", "cancelled", "declined", "transferring"] {
            record.status = status.into();
            assert!(read_received_text_from_record(&record).is_err());
        }
        record.status = "completed".into();
        record.direction = "send".into();
        assert!(read_received_text_from_record(&record).is_err());
    });
}

#[test]
fn read_received_text_requires_one_text_file_only() {
    with_text_file(|mut record| {
        let text = PathBuf::from(&record.received_paths[0]);
        let other = text.with_extension("md");
        fs::write(&other, "other").unwrap();
        record.file_count = 2;
        record.received_paths.push(other.display().to_string());
        assert!(read_received_text_from_record(&record).is_err());
        record.file_count = 1;
        assert!(read_received_text_from_record(&record).is_err());
        record.received_paths.remove(0);
        assert!(read_received_text_from_record(&record).is_err());
        record.received_paths.clear();
        assert!(read_received_text_from_record(&record).is_err());
    });
}

#[test]
fn read_received_text_checks_size_on_disk_and_utf8() {
    with_text_file(|mut record| {
        let path = PathBuf::from(&record.received_paths[0]).with_file_name("Story.TXT");
        record.received_paths[0] = path.display().to_string();
        fs::write(&path, "Hello").unwrap();
        assert_eq!(read_received_text_from_record(&record).unwrap(), "Hello");
        fs::write(&path, [0xff]).unwrap();
        assert!(read_received_text_from_record(&record).is_err());
        fs::write(&path, vec![b'a'; 2 * 1024 * 1024 + 1]).unwrap();
        assert!(read_received_text_from_record(&record).is_err());
    });
}
