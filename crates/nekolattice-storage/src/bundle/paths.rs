//! Paths for import and rollback. Only empty directories created by this import may be removed.
use std::{
    fs, io,
    path::{Path, PathBuf},
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};

use nekolattice_core::{NekoDropError, NekoDropResult};
use nekolattice_protocol::validate_transfer_manifest_path;

use super::fsutil::map_protocol_error;
use crate::exclusive::{is_reparse_point, regular_reader};

/// Keep the desktop and Local Bridge writers from interleaving publication and rollback.
/// Filesystem operations must still tolerate changes by other processes.
pub(super) fn bundle_writer() -> std::sync::MutexGuard<'static, ()> {
    static WRITER: Mutex<()> = Mutex::new(());
    WRITER.lock().unwrap_or_else(|poison| poison.into_inner())
}

pub(super) fn io_error(path: &Path, error: io::Error) -> NekoDropError {
    NekoDropError::Storage(format!("bundle path {}: {error}", path.display()))
}

pub(super) fn payload_path(manifest_path: &str) -> NekoDropResult<&str> {
    map_protocol_error(validate_transfer_manifest_path(manifest_path))?;
    manifest_path.strip_prefix("files/").ok_or_else(|| {
        NekoDropError::Storage(format!(
            "bundle import payload path must be under files/: {manifest_path}"
        ))
    })
}

pub(super) fn directory(path: &Path) -> io::Result<bool> {
    match fs::symlink_metadata(path) {
        Ok(m) if m.is_dir() && !is_reparse_point(&m) => Ok(true),
        Ok(_) => Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "expected a directory without links",
        )),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(false),
        Err(e) => Err(e),
    }
}

pub(super) fn ensure_directory(path: &Path) -> io::Result<bool> {
    match fs::create_dir(path) {
        Ok(()) => Ok(true),
        Err(e) if e.kind() == io::ErrorKind::AlreadyExists && directory(path)? => Ok(false),
        Err(e) => Err(e),
    }
}

/// Check every component below the import root. Never follow a link in a parent directory.
pub(super) fn parents_exist(root: &Path, relative: &str) -> io::Result<bool> {
    if !directory(root)? {
        return Ok(false);
    }
    for (end, _) in relative.match_indices('/') {
        if !directory(&root.join(&relative[..end]))? {
            return Ok(false);
        }
    }
    Ok(true)
}

pub(super) fn ensure_parents(
    root: &Path,
    relative: &str,
    created: &mut Vec<String>,
) -> NekoDropResult<()> {
    for (end, _) in relative.match_indices('/') {
        let segment = &relative[..end];
        let path = root.join(segment);
        if ensure_directory(&path).map_err(|e| io_error(&path, e))? {
            created.push(segment.to_owned());
        }
    }
    Ok(())
}

pub(super) fn remove_created_directories(root: &Path, created: &[String]) {
    for relative in created.iter().rev() {
        if parents_exist(root, relative).unwrap_or(false) {
            let path = root.join(relative);
            if directory(&path).unwrap_or(false) {
                // remove_dir fails harmlessly when the user has added anything.
                let _ = fs::remove_dir(path);
            }
        }
    }
}

/// Only use an exclusive, private directory allocated for this operation.
pub(super) fn work_directory(parent: &Path, purpose: &str) -> NekoDropResult<PathBuf> {
    #[cfg(not(unix))]
    let builder = fs::DirBuilder::new();
    #[cfg(unix)]
    let builder = {
        use std::os::unix::fs::DirBuilderExt;
        let mut builder = fs::DirBuilder::new();
        builder.mode(0o700);
        builder
    };
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    for index in 0..64 {
        let path = parent.join(format!(".{purpose}-{}-{now}-{index}", std::process::id()));
        match builder.create(&path) {
            Ok(()) => return Ok(path),
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(io_error(&path, e)),
        }
    }
    Err(NekoDropError::Storage(
        "could not reserve a private bundle directory".into(),
    ))
}

pub(super) fn matches_digest(path: &Path, expected: &str) -> NekoDropResult<bool> {
    let reader = regular_reader(path).map_err(|e| io_error(path, e))?;
    Ok(crate::checksum::sha256_reader(reader, path)?
        .value
        .eq_ignore_ascii_case(expected))
}
