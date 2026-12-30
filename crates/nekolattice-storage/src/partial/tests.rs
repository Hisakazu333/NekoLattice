use super::*;
use crate::write_received_file_with_resume_and_cancel;
use std::io::Cursor;

struct Root(PathBuf);
impl Root {
    fn new() -> Self {
        let path = std::env::temp_dir().join(format!(
            "nl-receipt-{}-{:?}",
            std::process::id(),
            std::thread::current().id()
        ));
        fs::create_dir(&path).unwrap();
        Self(path)
    }

    fn write(&self, prefix: u64, chunk: &[u8]) -> Option<Interruption> {
        let (result, pending) = capture_interruption(&self.0, || {
            write_received_file_with_resume_and_cancel(
                &self.0,
                "file",
                6,
                &hex::encode(Sha256::digest(b"123456")),
                prefix,
                &mut Cursor::new(chunk),
                |_| {},
                || false,
            )
        });
        assert_eq!(result.is_ok(), prefix + chunk.len() as u64 == 6);
        pending
    }

    fn path(&self) -> PathBuf {
        self.0.join("file.nekodrop-part")
    }
}

impl Drop for Root {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

#[test]
fn interrupted_receive_has_a_verifiable_receipt_but_a_completed_file_does_not() {
    let folder = Root::new();
    let first = folder.write(0, b"12").unwrap();
    assert!(first.previous.is_none());
    assert_eq!(first.proof.bytes, 2);
    assert!(first.proof.verify(&folder.0).is_some());
    let second = folder.write(2, b"34").unwrap();
    assert_eq!(second.previous.as_ref(), Some(&first.proof));
    assert!(first.proof.verify(&folder.0).is_none());
    assert!(second.proof.verify(&folder.0).is_some());
    assert!(folder.write(4, b"56").is_none());
    assert!(!second.proof.is_current(&folder.0));
    assert_eq!(fs::read(folder.0.join("file")).unwrap(), b"123456");
}

#[test]
fn verified_cleanup_touches_only_the_interrupted_file() {
    let folder = Root::new();
    let other = folder.0.join("notes.nekodrop-part");
    fs::write(&other, b"my notes").unwrap();
    let proof = folder.write(0, b"12").unwrap().proof;
    assert!(proof.verify(&folder.0).unwrap().remove(40).unwrap());
    assert!(!folder.path().exists());
    assert_eq!(fs::read(other).unwrap(), b"my notes");
}

#[test]
fn changed_content_or_a_replacement_after_review_survives() {
    let folder = Root::new();
    let proof = folder.write(0, b"12").unwrap().proof;
    let meta = fs::metadata(folder.path()).unwrap();
    fs::write(folder.path(), b"34").unwrap();
    filetime::set_file_mtime(
        folder.path(),
        filetime::FileTime::from_last_modification_time(&meta),
    )
    .unwrap();
    assert!(proof.is_current(&folder.0));
    assert!(proof.verify(&folder.0).is_none());
    fs::write(folder.path(), b"12").unwrap();
    filetime::set_file_mtime(
        folder.path(),
        filetime::FileTime::from_last_modification_time(&meta),
    )
    .unwrap();
    let checked = proof.verify(&folder.0).unwrap();
    fs::rename(folder.path(), folder.0.join("first")).unwrap();
    fs::write(folder.path(), b"12").unwrap();
    filetime::set_file_mtime(
        folder.path(),
        filetime::FileTime::from_last_modification_time(&meta),
    )
    .unwrap();
    assert!(!checked.remove(1).unwrap());
    assert_eq!(fs::read(folder.path()).unwrap(), b"12");
}

#[test]
fn nested_observers_do_not_claim_unrelated_receives() {
    let folder = Root::new();
    let (inner, outer) = capture_interruption(&folder.0, || folder.write(0, b"1"));
    assert!(inner.is_some());
    assert!(outer.is_none());
    let proof = inner.unwrap().proof;
    let occupied = folder.0.join(".nekolattice-clean-0000000000000001.tmp");
    fs::write(&occupied, b"busy").unwrap();
    assert!(proof.verify(&folder.0).unwrap().remove(1).is_err());
    assert_eq!(fs::read(occupied).unwrap(), b"busy");
    assert!(folder.path().exists());
}

#[test]
fn a_new_destination_after_verification_prevents_cleanup() {
    let folder = Root::new();
    let proof = folder.write(0, b"12").unwrap().proof;
    let checked = proof.verify(&folder.0).unwrap();
    fs::write(folder.0.join("file"), b"completed").unwrap();
    assert!(!checked.remove(7).unwrap());
    assert_eq!(fs::read(folder.path()).unwrap(), b"12");
    assert_eq!(fs::read(folder.0.join("file")).unwrap(), b"completed");
}

#[cfg(windows)]
#[test]
fn a_different_quarantined_object_cannot_be_deleted() {
    let folder = Root::new();
    let proof = folder.write(0, b"12").unwrap().proof;
    let checked = proof.verify(&folder.0).unwrap();
    let other = folder.0.join("other");
    fs::write(&other, b"12").unwrap();
    let time =
        filetime::FileTime::from_last_modification_time(&fs::metadata(folder.path()).unwrap());
    filetime::set_file_mtime(&other, time).unwrap();
    assert!(!checked.remove_staged(&other).unwrap());
    assert_eq!(fs::read(other).unwrap(), b"12");
}

#[cfg(windows)]
#[test]
fn a_busy_partial_stays_at_its_original_path() {
    let folder = Root::new();
    let proof = folder.write(0, b"12").unwrap().proof;
    let checked = proof.verify(&folder.0).unwrap();
    let writer = fs::OpenOptions::new()
        .write(true)
        .open(folder.path())
        .unwrap();

    assert!(!matches!(checked.remove(9), Ok(true)));
    drop(writer);
    assert_eq!(fs::read(folder.path()).unwrap(), b"12");
    assert_eq!(fs::read_dir(&folder.0).unwrap().count(), 1);
}
