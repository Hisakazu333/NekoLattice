//! 给 NekoLattice 自己的文件夹换上带猫脸的图标，在访达里一眼能认出来。
//!
//! 只碰两种文件夹：刚由应用新建的，和名字就叫 NekoLattice 的。用户另选的现成文件夹不动。
//! 每个文件夹只换一次：已经有自定义图标的不覆盖，换过之后被用户去掉的也不再加回来。
//! 换不成（权限、网络盘等）不影响收件。目前只有 macOS 会换，其他系统只建文件夹。
use std::path::Path;

/// 建好收件文件夹；是 NekoLattice 自己的就顺手换上图标。
pub(crate) fn create_receive_folder(path: &Path) -> std::io::Result<()> {
    let existed = path.is_dir();
    std::fs::create_dir_all(path)?;
    if !existed || named_after_app(path) {
        #[cfg(target_os = "macos")]
        macos::decorate(path);
    }
    Ok(())
}

fn named_after_app(path: &Path) -> bool {
    path.file_name()
        .is_some_and(|name| name.eq_ignore_ascii_case("NekoLattice"))
}

#[cfg(target_os = "macos")]
mod macos {
    use std::ffi::{CStr, CString};
    use std::os::unix::ffi::OsStrExt;
    use std::path::Path;
    use std::sync::Mutex;

    use nekolattice_storage::finder_icon::FINDER_ICON_FILE;
    use objc2::{rc::autoreleasepool, AnyThread};
    use objc2_app_kit::{NSImage, NSWorkspace, NSWorkspaceIconCreationOptions};
    use objc2_foundation::{NSData, NSString};

    static ICON: &[u8] = include_bytes!("../icons/folder/folder.icns");
    /// 换过图标的记号，记在文件夹自己身上，跟着它改名、搬家。
    const DONE: &CStr = c"app.nekolattice.folder-icon";
    /// 访达「自定文件夹」（选颜色或符号）存放的位置。
    const FINDER_STYLE: &CStr = c"com.apple.icon.folder#S";
    static BUSY: Mutex<()> = Mutex::new(());

    pub(super) fn decorate(path: &Path) {
        let Ok(raw) = CString::new(path.as_os_str().as_bytes()) else {
            return;
        };
        // 一次只换一个：开收件和改位置可能同时走到这里，系统的换图标不能并着跑。
        let _one_at_a_time = BUSY.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        if path.join(FINDER_ICON_FILE).exists() || has(&raw, DONE) || has(&raw, FINDER_STYLE) {
            return;
        }
        if place(path, set_icon) {
            mark_done(&raw);
        }
    }

    /// 电脑忙的时候，系统会报失败却留下一个写了一半的图标文件；留着它，以后每次都会当成已经换过。
    /// 所以失败就清掉再试，三次都不行就干净地留到下次。调用前已确认原来没有图标文件，清掉的只会是残留。
    pub(super) fn place(path: &Path, mut set: impl FnMut(&Path) -> bool) -> bool {
        for attempt in 0..3 {
            if attempt > 0 {
                std::thread::sleep(std::time::Duration::from_millis(60));
            }
            if set(path) {
                return true;
            }
            let _ = std::fs::remove_file(path.join(FINDER_ICON_FILE));
        }
        false
    }

    fn set_icon(path: &Path) -> bool {
        let Some(path) = path.to_str() else {
            return false;
        };
        autoreleasepool(|_| {
            let data = NSData::with_bytes(ICON);
            let Some(image) = NSImage::initWithData(NSImage::alloc(), &data) else {
                return false;
            };
            NSWorkspace::sharedWorkspace().setIcon_forFile_options(
                Some(&image),
                &NSString::from_str(path),
                NSWorkspaceIconCreationOptions::empty(),
            )
        })
    }

    fn has(path: &CStr, name: &CStr) -> bool {
        // SAFETY: 两个指针都来自活着的 CStr；缓冲区为空时只返回长度，不写内存。
        unsafe { libc::getxattr(path.as_ptr(), name.as_ptr(), std::ptr::null_mut(), 0, 0, 0) >= 0 }
    }

    fn mark_done(path: &CStr) {
        let value = b"1";
        // SAFETY: 指针都来自活着的值，长度与 value 一致。写不进去就算了，最多以后再试一次。
        unsafe {
            libc::setxattr(
                path.as_ptr(),
                DONE.as_ptr(),
                value.as_ptr().cast(),
                value.len(),
                0,
                0,
            );
        }
    }
}

#[cfg(target_os = "macos")]
#[cfg(test)]
mod tests {
    use super::*;
    use nekolattice_storage::finder_icon::FINDER_ICON_FILE;
    use std::fs;
    use std::path::PathBuf;

    struct Scratch(PathBuf);

    impl Scratch {
        fn new(label: &str) -> Self {
            let root = std::env::temp_dir().join(format!(
                "nl-folder-icon-{label}-{}-{}",
                std::process::id(),
                nekolattice_core::now_ms()
            ));
            fs::create_dir(&root).unwrap();
            Self(root)
        }
    }

    impl Drop for Scratch {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn has_icon(path: &Path) -> bool {
        path.join(FINDER_ICON_FILE).exists()
    }

    #[test]
    fn a_folder_the_app_creates_gets_the_icon() {
        let scratch = Scratch::new("new");
        let folder = scratch.0.join("收件");
        create_receive_folder(&folder).unwrap();
        assert!(has_icon(&folder));
    }

    #[test]
    fn an_existing_folder_is_only_touched_when_it_carries_the_app_name() {
        let scratch = Scratch::new("existing");
        let documents = scratch.0.join("文稿");
        let own = scratch.0.join("nekolattice");
        fs::create_dir(&documents).unwrap();
        fs::create_dir(&own).unwrap();
        fs::write(own.join("note.txt"), b"keep").unwrap();

        create_receive_folder(&documents).unwrap();
        create_receive_folder(&own).unwrap();

        assert!(!has_icon(&documents));
        assert!(has_icon(&own));
        assert_eq!(fs::read(own.join("note.txt")).unwrap(), b"keep");
    }

    #[test]
    fn an_icon_the_user_set_or_removed_is_left_alone() {
        let scratch = Scratch::new("choice");
        let custom = scratch.0.join("custom").join("NekoLattice");
        fs::create_dir_all(&custom).unwrap();
        fs::write(custom.join(FINDER_ICON_FILE), b"mine").unwrap();
        create_receive_folder(&custom).unwrap();
        assert_eq!(fs::read(custom.join(FINDER_ICON_FILE)).unwrap(), b"mine");

        let own = scratch.0.join("NekoLattice");
        create_receive_folder(&own).unwrap();
        fs::remove_file(own.join(FINDER_ICON_FILE)).unwrap();
        create_receive_folder(&own).unwrap();
        assert!(!has_icon(&own));
    }

    #[test]
    fn a_half_written_icon_is_cleared_and_tried_again() {
        let scratch = Scratch::new("half");
        let icon = scratch.0.join(FINDER_ICON_FILE);

        let mut tries = 0;
        assert!(macos::place(&scratch.0, |_| {
            tries += 1;
            assert!(!icon.exists(), "each try starts clean");
            fs::write(&icon, if tries == 1 { "half" } else { "whole" }).unwrap();
            tries == 2
        }));
        assert_eq!(fs::read(&icon).unwrap(), b"whole");

        fs::remove_file(&icon).unwrap();
        assert!(!macos::place(&scratch.0, |_| {
            fs::write(&icon, b"half").unwrap();
            false
        }));
        assert!(!icon.exists(), "nothing is left to block the next launch");
    }
}
