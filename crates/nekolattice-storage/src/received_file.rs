use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

use nekolattice_core::{NekoDropError, NekoDropResult};
use sha2::{Digest, Sha256};

use crate::exclusive;
use crate::receive_dir::{check_receive_file, safe_join_receive_path};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReceivedFile {
    pub path: PathBuf,
    pub manifest_path: String,
    pub bytes_written: u64,
    pub sha256: String,
    pub verified: bool,
}

pub fn write_received_file<R: Read>(
    receive_dir: &Path,
    manifest_path: &str,
    expected_size: u64,
    expected_sha256: &str,
    reader: &mut R,
) -> NekoDropResult<ReceivedFile> {
    write_received_file_with_progress(
        receive_dir,
        manifest_path,
        expected_size,
        expected_sha256,
        reader,
        |_| {},
    )
}

pub fn write_received_file_with_progress<R, F>(
    receive_dir: &Path,
    manifest_path: &str,
    expected_size: u64,
    expected_sha256: &str,
    reader: &mut R,
    on_progress: F,
) -> NekoDropResult<ReceivedFile>
where
    R: Read,
    F: FnMut(u64),
{
    write_received_file_with_progress_and_cancel(
        receive_dir,
        manifest_path,
        expected_size,
        expected_sha256,
        reader,
        on_progress,
        || false,
    )
}

pub fn write_received_file_with_progress_and_cancel<R, F, C>(
    receive_dir: &Path,
    manifest_path: &str,
    expected_size: u64,
    expected_sha256: &str,
    reader: &mut R,
    on_progress: F,
    should_cancel: C,
) -> NekoDropResult<ReceivedFile>
where
    R: Read + ?Sized,
    F: FnMut(u64),
    C: FnMut() -> bool,
{
    write_received_file_with_resume_and_cancel(
        receive_dir,
        manifest_path,
        expected_size,
        expected_sha256,
        0,
        reader,
        on_progress,
        should_cancel,
    )
}

#[allow(clippy::too_many_arguments)] // _at 参数化测试辅助的既有签名风格
pub fn write_received_file_with_resume_and_cancel<R, F, C>(
    receive_dir: &Path,
    manifest_path: &str,
    expected_size: u64,
    expected_sha256: &str,
    initial_bytes: u64,
    reader: &mut R,
    mut on_progress: F,
    mut should_cancel: C,
) -> NekoDropResult<ReceivedFile>
where
    R: Read + ?Sized,
    F: FnMut(u64),
    C: FnMut() -> bool,
{
    if expected_sha256.trim().is_empty() {
        return Err(NekoDropError::Storage(
            "expected SHA-256 checksum cannot be empty".into(),
        ));
    }
    if initial_bytes > expected_size {
        return Err(NekoDropError::Storage(format!(
            "resume offset exceeds expected size for {manifest_path}: {initial_bytes} > {expected_size}"
        )));
    }

    let destination = safe_join_receive_path(receive_dir, manifest_path)?;
    let partial_path = partial_path_for(&destination)?;

    check_receive_file(&partial_path)?;
    // Zero means both "nothing received yet" and "complete" for an empty file.
    // Only reuse a complete file if it actually exists; a new one still goes
    // through creation, SHA-256 verification and exclusive publication.
    if initial_bytes == expected_size
        && (expected_size != 0 || destination.exists() || partial_path.exists())
    {
        return finalize_existing_resume_file(
            destination,
            partial_path,
            manifest_path,
            expected_size,
            expected_sha256,
        );
    }

    if destination.exists() {
        return Err(NekoDropError::Storage(format!(
            "destination already exists: {}",
            destination.display()
        )));
    }

    let parent = destination.parent().ok_or_else(|| {
        NekoDropError::Storage(format!(
            "destination has no parent directory: {}",
            destination.display()
        ))
    })?;
    fs::create_dir_all(parent).map_err(|error| {
        NekoDropError::Storage(format!("failed to create {}: {error}", parent.display()))
    })?;

    if initial_bytes == 0 && partial_path.exists() {
        // A leftover partial has no resume offset attached to this attempt, so
        // the incoming transfer is authoritative: discard the stale partial
        // instead of refusing the transfer until the user deletes it by hand.
        fs::remove_file(&partial_path).map_err(|error| {
            NekoDropError::Storage(format!(
                "failed to remove stale partial {}: {error}",
                partial_path.display()
            ))
        })?;
    }

    let mut hasher = Sha256::new();
    let mut partial_file = if initial_bytes == 0 {
        exclusive::create_private(&partial_path).map_err(|error| {
            NekoDropError::Storage(format!(
                "failed to create {}: {error}",
                partial_path.display()
            ))
        })?
    } else {
        let file = hash_existing_partial_prefix(&partial_path, initial_bytes, &mut hasher)?;
        on_progress(initial_bytes);
        file
    };
    let previous = (initial_bytes > 0)
        .then(|| {
            crate::partial::PartialProof::capture(
                &partial_file,
                manifest_path,
                initial_bytes,
                &hasher,
            )
        })
        .flatten();
    let mut remaining = expected_size.saturating_sub(initial_bytes);
    let mut buffer = [0_u8; 64 * 1024];
    let mut bytes_written = initial_bytes;

    let write_result = (|| -> NekoDropResult<()> {
        while remaining > 0 {
            if should_cancel() {
                // Keep the partial on disk so a later attempt can resume from it,
                // matching the early-EOF behavior below.
                return Err(NekoDropError::TransferCancelled);
            }

            let max_read = remaining.min(buffer.len() as u64) as usize;
            let read = reader.read(&mut buffer[..max_read]).map_err(|error| {
                NekoDropError::Storage(format!("failed to read incoming file payload: {error}"))
            })?;
            if read == 0 {
                return Err(NekoDropError::Storage(format!(
                    "incoming file ended early after {bytes_written} of {expected_size} bytes"
                )));
            }

            partial_file.write_all(&buffer[..read]).map_err(|error| {
                NekoDropError::Storage(format!(
                    "failed to write {}: {error}",
                    partial_path.display()
                ))
            })?;
            hasher.update(&buffer[..read]);
            bytes_written += read as u64;
            remaining -= read as u64;
            on_progress(bytes_written);

            if should_cancel() {
                return Err(NekoDropError::TransferCancelled);
            }
        }

        partial_file.flush().map_err(|error| {
            NekoDropError::Storage(format!(
                "failed to flush {}: {error}",
                partial_path.display()
            ))
        })?;
        Ok(())
    })();
    if let Err(err) = write_result {
        // Never claim a prefix we cannot identify or an already complete file.
        if bytes_written < expected_size && (initial_bytes == 0 || previous.is_some()) {
            crate::partial::observe_failure(
                receive_dir,
                &partial_file,
                manifest_path,
                bytes_written,
                &hasher,
                previous,
            );
        }
        return Err(err);
    }

    drop(partial_file);
    let actual_sha256 = hex::encode(hasher.finalize());
    if !actual_sha256.eq_ignore_ascii_case(expected_sha256) {
        // The partial provably does not match the expected content; keeping it
        // would poison every future resume attempt with the same bad prefix.
        let _ = fs::remove_file(&partial_path);
        return Err(NekoDropError::Storage(format!(
            "checksum mismatch for {manifest_path}: expected {expected_sha256}, got {actual_sha256}"
        )));
    }

    publish_verified_file(&partial_path, &destination)?;

    Ok(ReceivedFile {
        path: destination,
        manifest_path: manifest_path.to_string(),
        bytes_written,
        sha256: actual_sha256,
        verified: true,
    })
}

fn publish_verified_file(partial: &Path, destination: &Path) -> NekoDropResult<()> {
    exclusive::rename_new(partial, destination)
        .map_err(|error| publication_error(destination, error))
}

fn publication_error(destination: &Path, error: std::io::Error) -> NekoDropError {
    let message = format!("failed to finalize {}: {error}", destination.display());
    // Some Linux mounts reject RENAME_NOREPLACE even for a new file.
    // An ordinary rename could replace a file created after our last check.
    #[cfg(target_os = "linux")]
    if matches!(
        error.raw_os_error(),
        Some(libc::EINVAL | libc::EOPNOTSUPP | libc::ENOSYS)
    ) {
        return NekoDropError::Storage(format!(
            "{message}. This filesystem may not support renaming without overwriting. \
             Retry in a new folder on a native Linux filesystem."
        ));
    }
    NekoDropError::Storage(message)
}

fn finalize_existing_resume_file(
    destination: PathBuf,
    partial_path: PathBuf,
    manifest_path: &str,
    expected_size: u64,
    expected_sha256: &str,
) -> NekoDropResult<ReceivedFile> {
    if destination.exists() {
        verify_existing_complete_file(&destination, manifest_path, expected_size, expected_sha256)?;
        return Ok(ReceivedFile {
            path: destination,
            manifest_path: manifest_path.to_string(),
            bytes_written: expected_size,
            sha256: expected_sha256.to_string(),
            verified: true,
        });
    }

    if !partial_path.exists() {
        return Err(NekoDropError::Storage(format!(
            "resume offset expects existing file for {manifest_path}"
        )));
    }

    verify_existing_complete_file(&partial_path, manifest_path, expected_size, expected_sha256)?;
    publish_verified_file(&partial_path, &destination)?;

    Ok(ReceivedFile {
        path: destination,
        manifest_path: manifest_path.to_string(),
        bytes_written: expected_size,
        sha256: expected_sha256.to_string(),
        verified: true,
    })
}

fn verify_existing_complete_file(
    path: &Path,
    manifest_path: &str,
    expected_size: u64,
    expected_sha256: &str,
) -> NekoDropResult<()> {
    let metadata = fs::metadata(path).map_err(|error| {
        NekoDropError::Storage(format!(
            "failed to read metadata for {}: {error}",
            path.display()
        ))
    })?;
    if !metadata.is_file() {
        return Err(NekoDropError::Storage(format!(
            "resume path is not a file: {}",
            path.display()
        )));
    }
    if metadata.len() != expected_size {
        return Err(NekoDropError::Storage(format!(
            "resume complete file size mismatch for {manifest_path}: {} != {}",
            metadata.len(),
            expected_size
        )));
    }
    let actual_sha256 = crate::checksum::sha256_file(path)?.value;
    if !actual_sha256.eq_ignore_ascii_case(expected_sha256) {
        return Err(NekoDropError::Storage(format!(
            "checksum mismatch for {manifest_path}: expected {expected_sha256}, got {actual_sha256}"
        )));
    }
    Ok(())
}

fn hash_existing_partial_prefix(
    partial_path: &Path,
    initial_bytes: u64,
    hasher: &mut Sha256,
) -> NekoDropResult<File> {
    // Hash and append on the same regular file, even if a path is replaced while hashing.
    let mut file = exclusive::resume_handle(partial_path).map_err(|error| {
        NekoDropError::Storage(format!(
            "failed to open {} for resume: {error}",
            partial_path.display()
        ))
    })?;
    let metadata = file.metadata().map_err(|error| {
        NekoDropError::Storage(format!(
            "failed to read metadata for {}: {error}",
            partial_path.display()
        ))
    })?;
    if !metadata.is_file() {
        return Err(NekoDropError::Storage(format!(
            "resume partial is not a file: {}",
            partial_path.display()
        )));
    }
    if metadata.len() != initial_bytes {
        return Err(NekoDropError::Storage(format!(
            "resume partial size mismatch for {}: {} != {}",
            partial_path.display(),
            metadata.len(),
            initial_bytes
        )));
    }

    let mut remaining = initial_bytes;
    let mut buffer = [0_u8; 64 * 1024];

    while remaining > 0 {
        let max_read = remaining.min(buffer.len() as u64) as usize;
        let read = file.read(&mut buffer[..max_read]).map_err(|error| {
            NekoDropError::Storage(format!(
                "failed to read {} for resume hashing: {error}",
                partial_path.display()
            ))
        })?;
        if read == 0 {
            return Err(NekoDropError::Storage(format!(
                "resume partial ended early for {}",
                partial_path.display()
            )));
        }
        hasher.update(&buffer[..read]);
        remaining -= read as u64;
    }

    Ok(file)
}

pub(crate) fn partial_path_for(destination: &Path) -> NekoDropResult<PathBuf> {
    let file_name = destination
        .file_name()
        .and_then(|value| value.to_str())
        .ok_or_else(|| {
            NekoDropError::Storage(format!(
                "destination has no valid file name: {}",
                destination.display()
            ))
        })?;

    Ok(destination.with_file_name(format!("{file_name}.nekodrop-part")))
}

#[cfg(test)]
mod tests;
