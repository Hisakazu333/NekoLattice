//! Tests for the private ledger, retention policy and concurrent receive guard.
use super::*;
use nekolattice_storage::{
    partial::capture_interruption, write_received_file_with_resume_and_cancel,
};
use std::io::Cursor;

struct TestStore {
    base: PathBuf,
    cleanup: Cleanup,
}

impl TestStore {
    fn new() -> Self {
        let base = std::env::temp_dir().join(format!(
            "nl-cleanup-{}-{:?}",
            std::process::id(),
            std::thread::current().id()
        ));
        let root = base.join("inbox");
        fs::create_dir(&base).unwrap();
        fs::create_dir(&root).unwrap();
        Self {
            cleanup: Cleanup::new(&base, &root).unwrap(),
            base,
        }
    }

    fn interrupt(&self, name: &str, offset: u64, at: u64) {
        let root = &self.cleanup.root;
        let (result, event) = capture_interruption(root, || {
            write_received_file_with_resume_and_cancel(
                root,
                name,
                12,
                &hex::encode(Sha256::digest(b"123123123123")),
                offset,
                &mut Cursor::new(b"123"),
                |_| {},
                || false,
            )
        });
        assert!(result.is_err());
        self.cleanup.record(event.unwrap(), at).unwrap();
    }
}
impl Drop for TestStore {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.base);
    }
}

#[test]
fn clearing_a_snapshot_skips_newly_interrupted_files_and_new_resume_attempts() {
    let store = TestStore::new();
    let c = &store.cleanup;
    store.interrupt("one", 0, 1);
    store.interrupt("two", 0, 1);
    let ids: Vec<_> = c
        .review()
        .unwrap()
        .items
        .into_iter()
        .map(|i| i.id)
        .collect();
    assert_eq!(ids.len(), 2);
    store.interrupt("two", 3, 2);
    store.interrupt("three", 0, 3);
    assert_eq!(c.clear(&c.scope, &ids, || None::<()>).unwrap_err(), BUSY);
    assert_eq!(c.clear(&c.scope, &ids, || Some(())).unwrap(), 1);
    let items = c.review().unwrap().items;
    assert_eq!(items.len(), 2);
    assert_eq!((items[1].path.as_str(), items[1].bytes), ("two", 6));
    assert_eq!(items[0].path, "three");
    assert_eq!(c.clear(&c.scope, &ids, || Some(())).unwrap(), 0);
    assert!(c.clear("wrong", &ids, || Some(())).is_err());
}

#[test]
fn only_explicit_opt_in_and_the_current_folders_own_age_limit_apply() {
    let store = TestStore::new();
    let c = &store.cleanup;
    store.interrupt("old", 0, DAY);
    store.interrupt("recent", 0, 7 * DAY);
    assert_eq!(c.review().unwrap().days, 0);
    assert_eq!(c.expire(100 * DAY, || Some(())).unwrap(), 0);
    assert!(c.set_days(&c.scope, 1).is_err());
    c.set_days(&c.scope, 30).unwrap();
    assert_eq!(c.expire(8 * DAY, || Some(())).unwrap(), 0);
    c.set_days(&c.scope, 7).unwrap();
    assert_eq!(c.expire(8 * DAY - 1, || Some(())).unwrap(), 0);
    assert_eq!(c.expire(8 * DAY, || Some(())).unwrap(), 1);
    let next = Cleanup::new(&store.base, &store.base.join("other")).unwrap();
    assert_eq!(next.review().unwrap().days, 0);
    assert!(next.set_days(&c.scope, 7).is_err());
    c.set_days(&c.scope, 0).unwrap();
    assert_eq!(c.expire(100 * DAY, || Some(())).unwrap(), 0);
    assert_eq!(c.review().unwrap().items[0].path, "recent");
}

#[test]
fn unknown_or_edited_partials_cannot_be_adopted_by_resuming() {
    let store = TestStore::new();
    let c = &store.cleanup;
    fs::write(c.root.join("untracked.nekodrop-part"), b"123").unwrap();
    store.interrupt("untracked", 3, 1);
    assert!(c.review().unwrap().items.is_empty());
    store.interrupt("edited", 0, 2);
    fs::write(c.root.join("edited.nekodrop-part"), b"999").unwrap();
    store.interrupt("edited", 3, 3);
    assert!(c.review().unwrap().items.is_empty());
    assert_eq!(
        fs::read(c.root.join("edited.nekodrop-part")).unwrap(),
        b"999123"
    );
}

#[test]
fn a_new_receive_or_policy_change_during_verification_stops_removal() {
    let store = TestStore::new();
    let c = &store.cleanup;
    store.interrupt("one", 0, 1);
    c.set_days(&c.scope, 7).unwrap();
    let calls = std::cell::Cell::new(0);
    assert_eq!(
        c.expire(8 * DAY, || {
            calls.set(calls.get() + 1);
            (calls.get() == 1).then_some(())
        })
        .unwrap_err(),
        BUSY
    );
    assert_eq!(
        c.expire(8 * DAY, || {
            c.set_days(&c.scope, 0).unwrap();
            Some(())
        })
        .unwrap(),
        0
    );
    assert_eq!(c.review().unwrap().items.len(), 1);
}
