//! 登录时自动打开 NekoLattice。不引插件，按各系统自己的做法登记当前可执行文件：
//! macOS 写 ~/Library/LaunchAgents 下的 LaunchAgent，Windows 写当前用户的 Run 注册表项，
//! Linux 写 ~/.config/autostart 下的 .desktop。关掉就把这一项删掉。
//! 登记的是正在运行的这个可执行文件；应用换了位置后重新打开一次开关即可更新。

#[cfg(any(not(windows), test))]
use std::path::Path;
use std::path::PathBuf;

/// LaunchAgent 的 Label 沿用 Tauri identifier（机器标识，不随品牌改）
#[cfg(any(target_os = "macos", test))]
const LAUNCH_AGENT_LABEL: &str = "app.nekodrop.desktop";
#[cfg(any(target_os = "windows", test))]
const RUN_VALUE_NAME: &str = "NekoLattice";

fn current_exe() -> Result<PathBuf, String> {
    std::env::current_exe().map_err(|error| format!("找不到 NekoLattice 的可执行文件：{error}"))
}

#[cfg(not(windows))]
fn home_dir() -> Result<PathBuf, String> {
    std::env::var_os("HOME")
        .map(PathBuf::from)
        .ok_or_else(|| "找不到用户主目录".to_string())
}

#[cfg(any(target_os = "macos", test))]
fn xml_escape(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

/// macOS LaunchAgent：登录时运行一次这个可执行文件
#[cfg(any(target_os = "macos", test))]
pub(crate) fn macos_launch_agent(exe: &Path) -> String {
    format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>{label}</string>
  <key>ProgramArguments</key>
  <array>
    <string>{exe}</string>
  </array>
  <key>RunAtLoad</key>
  <true/>
</dict>
</plist>
"#,
        label = LAUNCH_AGENT_LABEL,
        exe = xml_escape(&exe.display().to_string())
    )
}

/// Linux 桌面环境的自动启动项
#[cfg(any(all(not(target_os = "macos"), not(target_os = "windows")), test))]
pub(crate) fn linux_desktop_entry(exe: &Path) -> String {
    // Exec 里的路径用双引号包起来，路径本身的反斜杠、双引号、反引号和 $ 按规范转义
    let quoted = exe
        .display()
        .to_string()
        .replace('\\', "\\\\")
        .replace('"', "\\\"")
        .replace('`', "\\`")
        .replace('$', "\\$");
    format!(
        "[Desktop Entry]\nType=Application\nName=NekoLattice\nExec=\"{quoted}\"\nX-GNOME-Autostart-enabled=true\n"
    )
}

#[cfg(target_os = "macos")]
fn entry_path() -> Result<PathBuf, String> {
    Ok(home_dir()?
        .join("Library")
        .join("LaunchAgents")
        .join(format!("{LAUNCH_AGENT_LABEL}.plist")))
}

#[cfg(all(not(target_os = "macos"), not(target_os = "windows")))]
fn entry_path() -> Result<PathBuf, String> {
    let base = std::env::var_os("XDG_CONFIG_HOME")
        .map(PathBuf::from)
        .map(Ok)
        .unwrap_or_else(|| home_dir().map(|home| home.join(".config")))?;
    Ok(base.join("autostart").join("nekolattice.desktop"))
}

#[cfg(not(target_os = "windows"))]
fn write_entry(path: &Path, content: &str) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|error| format!("无法创建 {}：{error}", parent.display()))?;
    }
    std::fs::write(path, content).map_err(|error| format!("无法写入 {}：{error}", path.display()))
}

#[cfg(not(target_os = "windows"))]
fn remove_entry(path: &Path) -> Result<(), String> {
    match std::fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(format!("无法删除 {}：{error}", path.display())),
    }
}

#[cfg(target_os = "macos")]
pub(crate) fn is_enabled() -> Result<bool, String> {
    Ok(entry_path()?.is_file())
}

#[cfg(target_os = "macos")]
pub(crate) fn set_enabled(enabled: bool) -> Result<(), String> {
    let path = entry_path()?;
    if enabled {
        write_entry(&path, &macos_launch_agent(&current_exe()?))
    } else {
        remove_entry(&path)
    }
}

#[cfg(all(not(target_os = "macos"), not(target_os = "windows")))]
pub(crate) fn is_enabled() -> Result<bool, String> {
    Ok(entry_path()?.is_file())
}

#[cfg(all(not(target_os = "macos"), not(target_os = "windows")))]
pub(crate) fn set_enabled(enabled: bool) -> Result<(), String> {
    let path = entry_path()?;
    if enabled {
        write_entry(&path, &linux_desktop_entry(&current_exe()?))
    } else {
        remove_entry(&path)
    }
}

#[cfg(target_os = "windows")]
const RUN_KEY: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";

#[cfg(target_os = "windows")]
pub(crate) fn is_enabled() -> Result<bool, String> {
    let status = std::process::Command::new("reg")
        .args(["query", RUN_KEY, "/v", RUN_VALUE_NAME])
        .output()
        .map_err(|error| format!("无法读取开机启动设置：{error}"))?
        .status;
    Ok(status.success())
}

#[cfg(target_os = "windows")]
pub(crate) fn set_enabled(enabled: bool) -> Result<(), String> {
    let output = if enabled {
        let exe = format!("\"{}\"", current_exe()?.display());
        std::process::Command::new("reg")
            .args([
                "add",
                RUN_KEY,
                "/v",
                RUN_VALUE_NAME,
                "/t",
                "REG_SZ",
                "/d",
                &exe,
                "/f",
            ])
            .output()
    } else {
        if !is_enabled()? {
            return Ok(());
        }
        std::process::Command::new("reg")
            .args(["delete", RUN_KEY, "/v", RUN_VALUE_NAME, "/f"])
            .output()
    }
    .map_err(|error| format!("无法修改开机启动设置：{error}"))?;
    if output.status.success() {
        Ok(())
    } else {
        Err(format!(
            "无法修改开机启动设置：{}",
            String::from_utf8_lossy(&output.stderr).trim()
        ))
    }
}

#[tauri::command(async)]
pub fn get_launch_at_login() -> Result<bool, String> {
    is_enabled()
}

#[tauri::command(async)]
pub fn set_launch_at_login(enabled: bool) -> Result<bool, String> {
    set_enabled(enabled)?;
    is_enabled()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn launch_agent_runs_this_executable_at_login() {
        let plist = macos_launch_agent(Path::new(
            "/Applications/NekoLattice.app/Contents/MacOS/NekoLattice",
        ));
        assert!(plist.contains("<string>app.nekodrop.desktop</string>"));
        assert!(plist
            .contains("<string>/Applications/NekoLattice.app/Contents/MacOS/NekoLattice</string>"));
        assert!(plist.contains("<key>RunAtLoad</key>\n  <true/>"));
    }

    #[test]
    fn launch_agent_escapes_paths_instead_of_breaking_the_plist() {
        let plist = macos_launch_agent(Path::new("/Users/a&b/<Neko>/NekoLattice"));
        assert!(plist.contains("/Users/a&amp;b/&lt;Neko&gt;/NekoLattice"));
        assert!(!plist.contains("a&b"));
    }

    #[test]
    fn desktop_entry_quotes_the_executable_path() {
        let entry = linux_desktop_entry(Path::new("/opt/Neko Lattice/$bin/NekoLattice"));
        assert!(entry.starts_with("[Desktop Entry]\n"));
        assert!(entry.contains("Exec=\"/opt/Neko Lattice/\\$bin/NekoLattice\"\n"));
        assert!(entry.contains("Name=NekoLattice\n"));
    }

    #[test]
    fn windows_run_value_uses_the_brand_name() {
        assert_eq!(RUN_VALUE_NAME, "NekoLattice");
    }
}
