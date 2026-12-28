//! Emit committed mutations from the same point that records the local notice.
//! Never replay the journal: its paths are truncated and it predates local grants.
use super::{now, Grant, Operation, RemoteAccessRuntime};
use nekolattice_protocol::{WorkspaceChange, WorkspaceChangeKind};
use std::path::Path;

pub(super) fn change_kind(op: Operation) -> Option<WorkspaceChangeKind> {
    Some(match op {
        Operation::Save => WorkspaceChangeKind::Save,
        Operation::Upload => WorkspaceChangeKind::Upload,
        Operation::CreateDirectory => WorkspaceChangeKind::CreateDirectory,
        Operation::Delete => WorkspaceChangeKind::Delete,
        Operation::Rename => WorkspaceChangeKind::Rename,
        _ => return None,
    })
}

impl RemoteAccessRuntime {
    pub fn on_change(&mut self, handler: impl Fn(WorkspaceChange) + Send + Sync + 'static) {
        self.on_change = Some(Box::new(handler));
    }

    pub(super) fn notify_change(
        &self,
        grant: &Grant,
        operation: Operation,
        path: Option<&str>,
        previous_path: Option<&str>,
    ) {
        let (Some(notify), Some(operation), Some(path)) =
            (&self.on_change, change_kind(operation), path)
        else {
            return;
        };
        // A remote path starts at the individual grant. A local watcher uses
        // the shared root, even if two devices were granted different subfolders.
        let Ok(prefix) = Path::new(&grant.root.path).strip_prefix(&grant.shared_root.path) else {
            return;
        };
        let Some(prefix) = prefix.to_str() else {
            return;
        };
        let relative = |name: &str| {
            if prefix.is_empty() {
                name.to_owned()
            } else {
                format!("{}/{name}", prefix.replace(std::path::MAIN_SEPARATOR, "/"))
            }
        };
        let change = WorkspaceChange {
            operation,
            path: relative(path),
            previous_path: previous_path.map(relative),
            changed_at_ms: now(),
        };
        if change.validate().is_ok() {
            notify(change);
        }
    }
}
