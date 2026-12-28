use std::path::{Component, Path, PathBuf};

use nekolattice_core::{NekoDropError, NekoDropResult};

pub fn safe_join_receive_path(receive_dir: &Path, manifest_path: &str) -> NekoDropResult<PathBuf> {
    let relative = Path::new(manifest_path);
    if relative.is_absolute() || relative.file_name().is_none() {
        return Err(NekoDropError::InvalidManifestPath(
            manifest_path.to_string(),
        ));
    }

    let mut path = receive_dir.to_path_buf();
    for component in relative.components() {
        if matches!(
            component,
            Component::ParentDir | Component::RootDir | Component::Prefix(_)
        ) {
            return Err(NekoDropError::InvalidManifestPath(
                manifest_path.to_string(),
            ));
        }
        path.push(component);
        check_receive_file(&path)?;
    }
    Ok(path)
}

/// Never resume into a link, or use a linked intermediate folder in a manifest.
pub(crate) fn check_receive_file(path: &Path) -> NekoDropResult<()> {
    match std::fs::symlink_metadata(path) {
        Ok(metadata) if crate::exclusive::is_reparse_point(&metadata) => Err(
            NekoDropError::InvalidManifestPath(path.display().to_string()),
        ),
        Ok(_) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(NekoDropError::Storage(e.to_string())),
    }
}
