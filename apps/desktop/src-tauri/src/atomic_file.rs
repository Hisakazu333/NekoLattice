//! Replace private desktop JSON in place. The temporary file is created next
//! to the destination so a failed write cannot truncate the current data.
use std::fs;

pub(crate) fn replace_private_file(path: &std::path::Path, bytes: &[u8]) -> std::io::Result<()> {
    use std::io::Write;
    let nonce = getrandom::u64().map_err(|error| std::io::Error::other(error.to_string()))?;
    let tmp = path.with_extension(format!("{nonce:016x}.tmp"));
    let mut options = fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options.open(&tmp)?;
    let result = file.write_all(bytes).and_then(|_| file.sync_all());
    drop(file);
    let result = result.and_then(|_| fs::rename(&tmp, path));
    if result.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    result
}
