use std::fs;
use std::io::Cursor;

use super::*;

#[test]
fn a_file_created_while_receiving_is_not_replaced() {
    let dir = unique_temp_dir("receive-publish");
    let dest = dir.join("sample.txt");
    let checksum = hex::encode(Sha256::digest(b"new"));
    let result = write_received_file_with_progress(
        &dir,
        "sample.txt",
        3,
        &checksum,
        &mut Cursor::new(b"new"),
        |_| fs::write(&dest, b"existing").unwrap(),
    );
    assert!(result.is_err());
    assert_eq!(fs::read(&dest).unwrap(), b"existing");
    assert_eq!(fs::read(partial_path_for(&dest).unwrap()).unwrap(), b"new");
    fs::remove_dir_all(dir).unwrap();
}

#[cfg(unix)]
#[test]
fn linked_receive_paths_and_linked_resume_prefixes_are_refused() {
    use std::os::unix::fs::symlink;
    let dir = unique_temp_dir("receive-link");
    let inbox = dir.join("inbox");
    fs::create_dir(&inbox).unwrap();
    let checksum = hex::encode(Sha256::digest(b"hello"));
    symlink(&dir, inbox.join("folder")).unwrap();
    assert!(write_received_file(
        &inbox,
        "folder/sample",
        5,
        &checksum,
        &mut Cursor::new(b"hello")
    )
    .is_err());
    assert!(!dir.join("sample").exists());
    let partial = inbox.join("sample.nekodrop-part");
    let existing = dir.join("original");
    fs::write(&existing, b"hel").unwrap();
    symlink(&existing, &partial).unwrap();
    for link_type in ["symbolic", "hard"] {
        if link_type == "hard" {
            fs::remove_file(&partial).unwrap();
            fs::hard_link(&existing, &partial).unwrap();
        }
        assert!(
            write_received_file_with_resume_and_cancel(
                &inbox,
                "sample",
                5,
                &checksum,
                3,
                &mut Cursor::new(b"lo"),
                |_| {},
                || false,
            )
            .is_err(),
            "{link_type}"
        );
        assert_eq!(fs::read(&existing).unwrap(), b"hel");
        assert!(!inbox.join("sample").exists());
    }
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn writes_received_file_after_checksum_verification() {
    let dir = unique_temp_dir("received-file");
    let payload = b"hello over network".to_vec();
    let checksum = "b0cda4b2fff9211aaa4c49df724a81dfbad65bb2d13015d22eec9fb9ab327786";
    let mut reader = Cursor::new(payload);

    let received =
        write_received_file(&dir, "folder/sample.txt", 18, checksum, &mut reader).unwrap();

    assert!(received.verified);
    assert_eq!(received.bytes_written, 18);
    assert_eq!(
        fs::read_to_string(dir.join("folder/sample.txt")).unwrap(),
        "hello over network"
    );
    assert!(!dir.join("folder/sample.txt.nekodrop-part").exists());

    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn rejects_checksum_mismatch() {
    let dir = unique_temp_dir("received-mismatch");
    let mut reader = Cursor::new(b"bad".to_vec());

    let result = write_received_file(
        &dir,
        "sample.txt",
        3,
        "0000000000000000000000000000000000000000000000000000000000000000",
        &mut reader,
    );

    assert!(result.is_err());

    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn cancelled_receive_keeps_partial_file_for_resume() {
    let dir = unique_temp_dir("received-cancel");
    let payload = b"hello over network".to_vec();
    let checksum = "b0cda4b2fff9211aaa4c49df724a81dfbad65bb2d13015d22eec9fb9ab327786";
    let reads = std::sync::Arc::new(std::sync::atomic::AtomicUsize::new(0));
    let mut reader = CountingReader {
        inner: Cursor::new(payload),
        reads: std::sync::Arc::clone(&reads),
    };
    let cancel_after_first_read = reads;

    let result = write_received_file_with_progress_and_cancel(
        &dir,
        "folder/sample.txt",
        18,
        checksum,
        &mut reader,
        |_| {},
        || cancel_after_first_read.load(std::sync::atomic::Ordering::SeqCst) > 0,
    );

    assert!(result.is_err());
    assert!(!dir.join("folder/sample.txt").exists());
    assert!(dir.join("folder/sample.txt.nekodrop-part").exists());

    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn checksum_mismatch_removes_poisoned_partial() {
    let dir = unique_temp_dir("received-mismatch-poison");
    let mut reader = Cursor::new(b"bad".to_vec());

    let result = write_received_file(
        &dir,
        "sample.txt",
        3,
        "0000000000000000000000000000000000000000000000000000000000000000",
        &mut reader,
    );

    assert!(result.is_err());
    assert!(!dir.join("sample.txt.nekodrop-part").exists());

    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn stale_zero_byte_partial_is_discarded_instead_of_blocking() {
    let dir = unique_temp_dir("received-stale-partial");
    fs::write(dir.join("sample.txt.nekodrop-part"), b"").unwrap();
    let checksum = "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824";
    let mut reader = Cursor::new(b"hello".to_vec());

    let received = write_received_file(&dir, "sample.txt", 5, checksum, &mut reader);

    assert!(received.is_ok());
    assert_eq!(fs::read_to_string(dir.join("sample.txt")).unwrap(), "hello");
    assert!(!dir.join("sample.txt.nekodrop-part").exists());

    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn stale_nonzero_partial_without_resume_offset_is_restarted() {
    let dir = unique_temp_dir("received-stale-partial-nonzero");
    fs::write(dir.join("sample.txt.nekodrop-part"), b"stale").unwrap();
    let checksum = "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824";
    let mut reader = Cursor::new(b"hello".to_vec());

    let received = write_received_file_with_resume_and_cancel(
        &dir,
        "sample.txt",
        5,
        checksum,
        0,
        &mut reader,
        |_| {},
        || false,
    );

    assert!(received.is_ok());
    assert_eq!(fs::read_to_string(dir.join("sample.txt")).unwrap(), "hello");

    fs::remove_dir_all(dir).unwrap();
}

struct CountingReader<R> {
    inner: R,
    reads: std::sync::Arc<std::sync::atomic::AtomicUsize>,
}

impl<R: Read> Read for CountingReader<R> {
    fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
        let read = self.inner.read(buf)?;
        self.reads.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        Ok(read)
    }
}

#[test]
fn resumes_receive_from_existing_partial_file() {
    let dir = unique_temp_dir("received-resume");
    fs::create_dir_all(dir.join("folder")).unwrap();
    fs::write(dir.join("folder/sample.txt.nekodrop-part"), b"hello ").unwrap();
    let checksum = "b94d27b9934d3e08a52e52d7da7dabfac484efe37a5380ee9088f7ace2efcde9";
    let mut reader = Cursor::new(b"world".to_vec());
    let mut progress = Vec::new();

    let received = write_received_file_with_resume_and_cancel(
        &dir,
        "folder/sample.txt",
        11,
        checksum,
        6,
        &mut reader,
        |bytes| progress.push(bytes),
        || false,
    )
    .unwrap();

    assert!(received.verified);
    assert_eq!(received.bytes_written, 11);
    assert_eq!(
        fs::read_to_string(dir.join("folder/sample.txt")).unwrap(),
        "hello world"
    );
    assert!(!dir.join("folder/sample.txt.nekodrop-part").exists());
    assert_eq!(progress, vec![6, 11]);

    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn finalizes_complete_partial_file_when_resume_offset_is_complete() {
    let dir = unique_temp_dir("received-resume-complete");
    fs::write(dir.join("sample.txt.nekodrop-part"), b"hello").unwrap();
    let checksum = "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824";
    let mut reader = Cursor::new(Vec::<u8>::new());

    let received = write_received_file_with_resume_and_cancel(
        &dir,
        "sample.txt",
        5,
        checksum,
        5,
        &mut reader,
        |_| {},
        || false,
    )
    .unwrap();

    assert!(received.verified);
    assert_eq!(fs::read_to_string(dir.join("sample.txt")).unwrap(), "hello");
    assert!(!dir.join("sample.txt.nekodrop-part").exists());

    fs::remove_dir_all(dir).unwrap();
}

fn unique_temp_dir(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!(
        "nekodrop-{name}-{}-{:?}",
        std::process::id(),
        std::thread::current().id()
    ));
    fs::create_dir_all(&dir).unwrap();
    dir
}

#[cfg(target_os = "linux")]
#[test]
fn unsupported_publication_suggests_a_different_filesystem() {
    let path = Path::new("sample.txt");
    for code in [libc::EINVAL, libc::EOPNOTSUPP, libc::ENOSYS] {
        let cause = std::io::Error::from_raw_os_error(code);
        let original = cause.to_string();
        let message = publication_error(path, cause).to_string();
        assert!(message.contains("sample.txt"));
        assert!(message.contains(&original));
        assert!(message.contains("native Linux filesystem"));
    }
}

#[cfg(target_os = "linux")]
#[test]
fn ordinary_publication_errors_keep_their_original_diagnosis() {
    let path = Path::new("sample.txt");
    for code in [libc::EEXIST, libc::EACCES, libc::ENOSPC] {
        let cause = std::io::Error::from_raw_os_error(code);
        let original = cause.to_string();
        let message = publication_error(path, cause).to_string();
        assert!(message.contains(&original));
        assert!(!message.contains("native Linux filesystem"));
    }
}
