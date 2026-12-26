//! On-demand logical size of the receive directory. Never open, follow or remove a file.
use std::fs;
use std::io;
use std::path::Path;

use serde::Serialize;

use crate::finder_icon::is_finder_icon;

const MAX_ENTRIES: usize = 50_000;
const MAX_DEPTH: usize = 24;
const MAX_SAMPLES: usize = 10;

#[derive(Default, Debug, Serialize)]
pub struct FolderUsage {
    pub files: usize,
    pub bytes: u64,
    pub partial_files: usize,
    pub partial_bytes: u64,
    /// A suffix is only a hint. Samples are display-only, never deletion targets.
    pub samples: Vec<PartialSample>,
    pub incomplete: bool,
}

#[derive(Debug, Serialize)]
pub struct PartialSample {
    pub relative_path: String,
    pub bytes: u64,
}

fn is_link(metadata: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        use windows_sys::Win32::Storage::FileSystem::FILE_ATTRIBUTE_REPARSE_POINT;
        if metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
            return true;
        }
    }
    metadata.file_type().is_symlink()
}

pub fn folder_usage(root: &Path) -> io::Result<FolderUsage> {
    scan(root, MAX_ENTRIES)
}

fn scan(root: &Path, mut remaining: usize) -> io::Result<FolderUsage> {
    let metadata = root.symlink_metadata()?;
    if !metadata.is_dir() || is_link(&metadata) {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "Expected a local directory",
        ));
    }
    let entries = fs::read_dir(root)?;
    let mut usage = FolderUsage::default();
    usage.add_entries(root, entries, 0, &mut remaining);
    Ok(usage)
}

impl FolderUsage {
    fn add_entries(
        &mut self,
        root: &Path,
        entries: fs::ReadDir,
        depth: usize,
        remaining: &mut usize,
    ) {
        for next in entries {
            if *remaining == 0 {
                self.incomplete = true;
                break;
            }
            *remaining -= 1;
            let Ok(entry) = next else {
                self.incomplete = true;
                continue;
            };
            // DirEntry::metadata does not follow symbolic links.
            let Ok(metadata) = entry.metadata() else {
                self.incomplete = true;
                continue;
            };
            if is_link(&metadata) {
                continue;
            }
            if metadata.is_dir() {
                if depth >= MAX_DEPTH {
                    self.incomplete = true;
                    continue;
                }
                match fs::read_dir(entry.path()) {
                    Ok(children) => self.add_entries(root, children, depth + 1, remaining),
                    Err(_) => self.incomplete = true,
                }
            } else if metadata.is_file() && !is_finder_icon(&entry.file_name()) {
                self.add_file(root, &entry.path(), metadata.len());
            }
        }
    }

    fn add_file(&mut self, root: &Path, path: &Path, bytes: u64) {
        self.files += 1;
        self.bytes = self.bytes.saturating_add(bytes);
        if !path
            .file_name()
            .is_some_and(|s| s.to_string_lossy().ends_with(".nekodrop-part"))
        {
            return;
        }
        self.partial_files += 1;
        self.partial_bytes = self.partial_bytes.saturating_add(bytes);
        if self.samples.len() < MAX_SAMPLES {
            if let Ok(relative) = path.strip_prefix(root) {
                self.samples.push(PartialSample {
                    relative_path: relative.to_string_lossy().into_owned(),
                    bytes,
                });
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(unix)]
    #[test]
    fn the_hidden_finder_icon_file_is_not_a_received_file() {
        let root = std::env::temp_dir().join(format!(
            "nl-usage-icon-{}-{}",
            std::process::id(),
            nekolattice_core::now_ms()
        ));
        fs::create_dir(&root).unwrap();
        fs::write(root.join("Icon\r"), []).unwrap();
        let usage = folder_usage(&root);
        fs::remove_dir_all(&root).unwrap();
        assert_eq!(usage.unwrap().files, 0);
    }

    #[test]
    fn scan_is_bounded_and_returns_only_relative_candidates_without_touching_files() {
        let root = std::env::temp_dir().join(format!(
            "nl-usage-{}-{}",
            std::process::id(),
            nekolattice_core::now_ms()
        ));
        fs::create_dir(&root).unwrap();
        let empty = folder_usage(&root).unwrap();
        assert_eq!(empty.files, 0);
        assert!(!empty.incomplete);
        let nested = root.join("中文");
        fs::create_dir(&nested).unwrap();
        fs::write(nested.join("note.txt"), b"hello").unwrap();
        for i in 0..12 {
            fs::write(nested.join(format!("{i}.nekodrop-part")), b"ok").unwrap();
        }
        #[cfg(unix)]
        {
            use std::os::unix::fs::symlink;
            symlink(&nested, root.join("link")).unwrap();
            symlink(nested.join("note.txt"), root.join("file.nekodrop-part")).unwrap();
            symlink(&root, nested.join("cycle")).unwrap();
            assert!(folder_usage(&root.join("link")).is_err());
        }
        let usage = folder_usage(&root).unwrap();
        assert_eq!((usage.files, usage.bytes), (13, 29));
        assert_eq!((usage.partial_files, usage.partial_bytes), (12, 24));
        assert!(!usage.incomplete);
        assert_eq!(usage.samples.len(), MAX_SAMPLES);
        assert!(usage
            .samples
            .iter()
            .all(|entry| Path::new(&entry.relative_path).starts_with("中文") && entry.bytes == 2));
        assert_eq!(fs::read(nested.join("1.nekodrop-part")).unwrap(), b"ok");
        assert!(scan(&root, 2).unwrap().incomplete);
        assert!(folder_usage(&nested.join("note.txt")).is_err());
        let mut bottom = nested;
        for _ in 0..MAX_DEPTH {
            bottom.push("a");
            fs::create_dir(&bottom).unwrap();
        }
        assert!(folder_usage(&root).unwrap().incomplete);
        fs::remove_dir_all(&root).unwrap();
        assert!(folder_usage(&root).is_err());
    }
}
