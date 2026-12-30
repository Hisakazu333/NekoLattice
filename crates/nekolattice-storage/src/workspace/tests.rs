use super::*;
use std::sync::atomic::{AtomicU64, Ordering};

static NEXT_TEST_DIRECTORY: AtomicU64 = AtomicU64::new(1);

struct TestDirectory(PathBuf);

impl TestDirectory {
    fn new(label: &str) -> Self {
        let sequence = NEXT_TEST_DIRECTORY.fetch_add(1, Ordering::Relaxed);
        let path = std::env::temp_dir().join(format!(
            "nekodrop-remote-fs-{label}-{}-{sequence}",
            std::process::id()
        ));
        fs::create_dir_all(&path).unwrap();
        Self(path)
    }
}

impl Drop for TestDirectory {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

#[test]
fn file_operations_stay_inside_selected_workspace_root() {
    let directory = TestDirectory::new("operations");
    let filesystem = RemoteFileSystem::open(&directory.0).unwrap();

    assert!(filesystem.list_directory(".").is_ok());
    assert!(filesystem.create_directory("../outside").is_err());
    filesystem.create_directory("src").unwrap();
    filesystem
        .write_file_chunk("src/main.rs", 0, true, b"fn main() {}")
        .unwrap();

    let (entries, truncated) = filesystem.list_directory("src").unwrap();
    assert!(!truncated);
    assert_eq!(entries.len(), 1);
    assert_eq!(entries[0].name, "main.rs");

    let (contents, eof, total_bytes) = filesystem
        .read_file_chunk("src/main.rs", 0, MAX_FILE_READ_BYTES)
        .unwrap();
    assert!(eof);
    assert_eq!(total_bytes, b"fn main() {}".len() as u64);
    assert_eq!(contents, b"fn main() {}");

    filesystem.rename("src/main.rs", "src/lib.rs").unwrap();
    filesystem.delete("src", true).unwrap();
    assert!(!directory.0.join("src").exists());
}

#[cfg(unix)]
#[test]
fn listing_leaves_out_the_hidden_finder_icon_file() {
    let directory = TestDirectory::new("finder-icon");
    fs::write(directory.0.join("Icon\r"), []).unwrap();
    fs::write(directory.0.join("Icon"), b"a real file").unwrap();
    let filesystem = RemoteFileSystem::open(&directory.0).unwrap();

    let (entries, _) = filesystem.list_directory("").unwrap();
    let names: Vec<_> = entries.iter().map(|entry| entry.name.as_str()).collect();
    assert_eq!(names, ["Icon"]);
}

#[cfg(unix)]
#[test]
fn file_operations_reject_symlink_escape() {
    let workspace = TestDirectory::new("symlink-workspace");
    let outside = TestDirectory::new("symlink-outside");
    fs::write(outside.0.join("secret.txt"), "secret").unwrap();
    std::os::unix::fs::symlink(&outside.0, workspace.0.join("linked")).unwrap();
    let filesystem = RemoteFileSystem::open(&workspace.0).unwrap();

    assert!(filesystem.list_directory("linked").is_err());
    assert!(filesystem
        .read_file_chunk("linked/secret.txt", 0, 16)
        .is_err());
}

fn temp_leftovers(directory: &Path) -> Vec<String> {
    fs::read_dir(directory)
        .unwrap()
        .filter_map(|entry| entry.ok())
        .map(|entry| entry.file_name().to_string_lossy().into_owned())
        .filter(|name| name.contains(".nekolattice-") && name.ends_with(".tmp"))
        .collect()
}

#[test]
fn saving_replaces_the_whole_file_and_leaves_no_temp_files() {
    let directory = TestDirectory::new("atomic-save");
    let filesystem = RemoteFileSystem::open(&directory.0).unwrap();
    fs::write(directory.0.join("notes.md"), "old content that is longer").unwrap();

    filesystem
        .write_file_chunk("notes.md", 0, true, b"new")
        .unwrap();

    assert_eq!(fs::read(directory.0.join("notes.md")).unwrap(), b"new");
    assert!(temp_leftovers(&directory.0).is_empty());
}

#[test]
fn partial_chunk_writes_keep_the_rest_of_the_file() {
    let directory = TestDirectory::new("atomic-chunk");
    let filesystem = RemoteFileSystem::open(&directory.0).unwrap();
    filesystem
        .write_file_chunk("greeting.txt", 0, true, b"hello world")
        .unwrap();

    filesystem
        .write_file_chunk("greeting.txt", 6, false, b"there")
        .unwrap();
    filesystem
        .write_file_chunk("greeting.txt", 11, false, b"!")
        .unwrap();

    assert_eq!(
        fs::read(directory.0.join("greeting.txt")).unwrap(),
        b"hello there!"
    );
    assert!(filesystem
        .write_file_chunk("greeting.txt", 99, false, b"gap")
        .is_err());
    assert_eq!(
        fs::read(directory.0.join("greeting.txt")).unwrap(),
        b"hello there!"
    );
    assert!(temp_leftovers(&directory.0).is_empty());
}

#[cfg(windows)]
#[test]
fn a_locked_destination_survives_a_failed_replace_and_can_be_saved_later() {
    use std::os::windows::fs::OpenOptionsExt;
    use windows_sys::Win32::Storage::FileSystem::FILE_SHARE_READ;

    let dir = TestDirectory::new("atomic-locked");
    let filesystem = RemoteFileSystem::open(&dir.0).unwrap();
    let path = dir.0.join("note");
    fs::write(&path, b"original").unwrap();
    let held = fs::OpenOptions::new()
        .read(true)
        .share_mode(FILE_SHARE_READ)
        .open(&path)
        .unwrap();
    assert!(filesystem
        .write_file_chunk("note", 0, true, b"next")
        .is_err());
    assert_eq!(fs::read(&path).unwrap(), b"original");
    assert!(temp_leftovers(&dir.0).is_empty());

    drop(held);
    filesystem
        .write_file_chunk("note", 0, true, b"next")
        .unwrap();
    assert_eq!(fs::read(path).unwrap(), b"next");
    assert!(temp_leftovers(&dir.0).is_empty());
}

#[cfg(windows)]
#[test]
fn a_read_only_destination_is_not_replaced_or_left_with_a_temp_file() {
    let dir = TestDirectory::new("atomic-readonly");
    let filesystem = RemoteFileSystem::open(&dir.0).unwrap();
    let path = dir.0.join("note");
    fs::write(&path, b"original").unwrap();
    let original = fs::metadata(&path).unwrap().permissions();
    let mut readonly = original.clone();
    readonly.set_readonly(true);
    fs::set_permissions(&path, readonly).unwrap();

    let result = filesystem.write_file_chunk("note", 0, true, b"next");
    fs::set_permissions(&path, original).unwrap();
    assert!(result.is_err());
    assert_eq!(fs::read(path).unwrap(), b"original");
    assert!(temp_leftovers(&dir.0).is_empty());
}

/// #297 验收：远程保存时目标电脑上的读者只会读到完整的旧内容或完整的新内容。
#[test]
fn a_concurrent_reader_never_sees_a_partial_save() {
    use std::sync::atomic::AtomicBool;
    use std::sync::Arc;

    let directory = TestDirectory::new("atomic-reader");
    let filesystem = RemoteFileSystem::open(&directory.0).unwrap();
    let first = vec![b'a'; 256 * 1024];
    let second = vec![b'b'; 200 * 1024];
    filesystem
        .write_file_chunk("shared.txt", 0, true, &first)
        .unwrap();

    let stop = Arc::new(AtomicBool::new(false));
    let reader = {
        let path = directory.0.join("shared.txt");
        let stop = stop.clone();
        let (first, second) = (first.clone(), second.clone());
        std::thread::spawn(move || {
            let mut reads = 0_u32;
            while !stop.load(Ordering::Relaxed) {
                // Windows 上替换的瞬间可能打不开，跳过这次；读到的内容必须是完整的某一版
                if let Ok(bytes) = fs::read(&path) {
                    assert!(
                        bytes == first || bytes == second,
                        "reader saw a partial file of {} bytes",
                        bytes.len()
                    );
                    reads += 1;
                }
            }
            reads
        })
    };

    for round in 0..200 {
        let next = if round % 2 == 0 { &second } else { &first };
        filesystem
            .write_file_chunk("shared.txt", 0, true, next)
            .unwrap();
    }
    stop.store(true, Ordering::Relaxed);
    let reads = reader.join().expect("reader thread saw a partial save");

    assert!(reads > 0);
    assert!(temp_leftovers(&directory.0).is_empty());
}

#[cfg(unix)]
#[test]
fn saving_keeps_the_original_permissions() {
    use std::os::unix::fs::PermissionsExt;

    let directory = TestDirectory::new("atomic-mode");
    let filesystem = RemoteFileSystem::open(&directory.0).unwrap();
    let path = directory.0.join("secret.env");
    fs::write(&path, "TOKEN=old").unwrap();
    fs::set_permissions(&path, fs::Permissions::from_mode(0o600)).unwrap();

    filesystem
        .write_file_chunk("secret.env", 0, true, b"TOKEN=new")
        .unwrap();

    assert_eq!(fs::read(&path).unwrap(), b"TOKEN=new");
    assert_eq!(
        fs::metadata(&path).unwrap().permissions().mode() & 0o777,
        0o600
    );
}

const DOWNLOAD_TOKEN: &str = "0123456789abcdef0123456789abcdef";

#[test]
fn download_reads_back_flushed_chunks_before_publication() {
    let dir = TestDirectory::new("download-readback");
    let mut download = DownloadFile::create(&dir.0, "result", DOWNLOAD_TOKEN).unwrap();
    download.append(0, b"ab").unwrap();
    assert!(download.append(1, b"c").is_err());
    download.append(2, b"cd").unwrap();

    let mut verified = Vec::new();
    download
        .reader()
        .unwrap()
        .read_to_end(&mut verified)
        .unwrap();
    assert_eq!(verified, b"abcd");
    assert!(!dir.0.join("result").exists());
    download.publish().unwrap();
    assert_eq!(fs::read(dir.0.join("result")).unwrap(), verified);
}

#[test]
fn download_preserves_a_destination_created_during_verification() {
    let dir = TestDirectory::new("download-conflict");
    let mut download = DownloadFile::create(&dir.0, "result", DOWNLOAD_TOKEN).unwrap();
    download.append(0, b"data").unwrap();
    drop(download.reader().unwrap());

    let target = dir.0.join("result");
    fs::write(&target, b"local").unwrap();
    assert!(download.publish().is_err());
    assert_eq!(fs::read(target).unwrap(), b"local");
    assert_eq!(fs::read_dir(&dir.0).unwrap().count(), 1);
}

#[test]
fn download_rejects_a_same_length_replacement_after_verification() {
    let dir = TestDirectory::new("download-replaced");
    let mut download = DownloadFile::create(&dir.0, "result", DOWNLOAD_TOKEN).unwrap();
    download.append(0, b"first").unwrap();
    drop(download.reader().unwrap());

    let part = dir
        .0
        .join(format!(".nekolattice-download-{DOWNLOAD_TOKEN}"));
    fs::rename(&part, dir.0.join("moved")).unwrap();
    fs::write(&part, b"other").unwrap();
    assert!(download.publish().is_err());
    assert!(!dir.0.join("result").exists());
    assert_eq!(fs::read(part).unwrap(), b"other");
}

#[cfg(windows)]
#[test]
fn download_allows_readers_but_blocks_a_second_writer() {
    use windows_sys::Win32::Foundation::ERROR_SHARING_VIOLATION;

    let dir = TestDirectory::new("download-writer");
    let mut download = DownloadFile::create(&dir.0, "result", DOWNLOAD_TOKEN).unwrap();
    download.append(0, b"data").unwrap();
    let part = dir
        .0
        .join(format!(".nekolattice-download-{DOWNLOAD_TOKEN}"));
    let error = fs::OpenOptions::new().write(true).open(&part).unwrap_err();
    assert_eq!(error.raw_os_error(), Some(ERROR_SHARING_VIOLATION as i32));
    assert_eq!(fs::read(&part).unwrap(), b"data");

    drop(download);
    assert!(!part.exists());
}

fn rewrite_with_older_timestamp(path: &Path) {
    fs::write(path, b"other").unwrap();
    // Force a distinct timestamp even on filesystems with coarse clocks.
    filetime::set_file_mtime(path, filetime::FileTime::from_unix_time(946_684_800, 0)).unwrap();
}

#[test]
fn upload_rejects_a_same_length_edit_to_the_source() {
    let dir = TestDirectory::new("upload-edited");
    let path = dir.0.join("source");
    fs::write(&path, b"first").unwrap();
    let source = UploadSource::open(&path).unwrap();

    rewrite_with_older_timestamp(&path);
    assert!(source.validate().is_err());
}

#[cfg(unix)]
#[test]
fn download_rejects_a_same_length_edit_by_another_writer() {
    let dir = TestDirectory::new("download-edited");
    let mut download = DownloadFile::create(&dir.0, "result", DOWNLOAD_TOKEN).unwrap();
    download.append(0, b"first").unwrap();
    drop(download.reader().unwrap());

    let part = dir
        .0
        .join(format!(".nekolattice-download-{DOWNLOAD_TOKEN}"));
    rewrite_with_older_timestamp(&part);
    assert!(download.publish().is_err());
    assert!(!dir.0.join("result").exists());
    assert_eq!(fs::read(part).unwrap(), b"other");
}
