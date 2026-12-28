//! Text snippet staging shared by the desktop app and the sidecar CLI.

use super::*;
use nekolattice_core::PRODUCT_NAME;

/// 文本快送暂存：把文本写入 base_dir 下的时间戳命名 .txt（同秒重名追加序号），
/// 供桌面端与 sidecar CLI 共用。
pub const MAX_TEXT_SNIPPET_BYTES: usize = 2 * 1024 * 1024;

pub fn stage_text_snippet(base_dir: &Path, text: &str, now_millis: u64) -> NekoDropResult<PathBuf> {
    let io_error = |error: std::io::Error| NekoDropError::Io {
        kind: error.kind().to_string(),
        message: error.to_string(),
    };
    // Saved queue entries contain the full path. Leave earlier staging directories untouched.
    let dir = base_dir.join("nekolattice-snippets");
    std::fs::create_dir_all(&dir).map_err(io_error)?;
    let seconds = (now_millis / 1000) % 86_400;
    let (hour, minute, second) = (seconds / 3600, (seconds % 3600) / 60, seconds % 60);
    // 同一秒重复发送时避免覆盖：文件已存在则追加序号
    let mut seq = 0;
    loop {
        let suffix = if seq == 0 {
            String::new()
        } else {
            format!("-{seq}")
        };
        let path = dir.join(format!(
            "{PRODUCT_NAME} 文本 {hour:02}{minute:02}{second:02}{suffix}.txt"
        ));
        use std::io::Write;
        let mut options = std::fs::OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        match options.open(&path) {
            Ok(mut file) => {
                if let Err(error) = file.write_all(text.as_bytes()) {
                    drop(file);
                    let _ = std::fs::remove_file(&path);
                    return Err(io_error(error));
                }
                return Ok(path);
            }
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => seq += 1,
            Err(error) => return Err(io_error(error)),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn simultaneous_snippets_have_distinct_files_and_keep_whitespace() {
        let root = std::env::temp_dir().join(format!(
            "lattice-snippets-{}-{}",
            std::process::id(),
            nekolattice_core::now_ms()
        ));
        std::thread::scope(|scope| {
            let sends: Vec<_> = (0..8)
                .map(|i| {
                    let root = &root;
                    scope.spawn(move || stage_text_snippet(root, &format!("  {i}\n"), 42).unwrap())
                })
                .collect();
            for (i, send) in sends.into_iter().enumerate() {
                let path = send.join().unwrap();
                assert_eq!(std::fs::read_to_string(&path).unwrap(), format!("  {i}\n"));
            }
        });
        std::fs::remove_dir_all(root).unwrap();
    }
}
