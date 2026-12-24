use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::Command;

use nekolattice_core::DEFAULT_RECEIVE_DIR;

pub(crate) fn expand_home_dir(path: &str) -> PathBuf {
    if path == "~" {
        return home_dir().unwrap_or_else(|| PathBuf::from(path));
    }

    if let Some(rest) = path.strip_prefix("~/") {
        if let Some(home) = home_dir() {
            return home.join(rest);
        }
    }

    PathBuf::from(path)
}

/// NekoLattice 自己的收件文件夹（~/Downloads/NekoLattice），收件第一次打开时自动建好。
pub(crate) fn default_receive_dir() -> PathBuf {
    expand_home_dir(DEFAULT_RECEIVE_DIR)
}

/// 选择窗口从哪里打开：给的目录还不存在时往上找到第一个存在的，都没有就不指定。
pub(crate) fn existing_start_dir(path: &Path) -> Option<PathBuf> {
    path.ancestors()
        .find(|candidate| !candidate.as_os_str().is_empty() && candidate.is_dir())
        .map(Path::to_path_buf)
}

fn home_dir() -> Option<PathBuf> {
    std::env::var_os("HOME").map(PathBuf::from)
}

pub(crate) fn bind_available_listener(
    bind_host: &str,
    requested_port: u16,
) -> Result<TcpListener, String> {
    let mut last_error = None;

    for offset in 0..20 {
        let Some(port) = requested_port.checked_add(offset) else {
            break;
        };
        match TcpListener::bind((bind_host, port)) {
            Ok(listener) => return Ok(listener),
            Err(error) => last_error = Some(format!("{bind_host}:{port}: {error}")),
        }
    }

    Err(format!(
        "无法监听端口，从 {requested_port} 起连续尝试失败：{}",
        last_error.unwrap_or_else(|| "没有可用端口".to_string())
    ))
}

#[derive(Debug, Clone, Copy)]
pub(crate) enum PathDialogKind {
    Files,
    Folders,
    /// 收件保存位置
    ReceiveFolder,
    /// 远程工作区开放给可信设备的共享文件夹
    SharedFolder,
    BundleSourceFolder,
}

impl PathDialogKind {
    fn prompt(self) -> &'static str {
        match self {
            PathDialogKind::Files => "选择要发送的文件",
            PathDialogKind::Folders => "选择要发送的文件夹",
            PathDialogKind::ReceiveFolder => "选择收到的文件存到哪里",
            PathDialogKind::SharedFolder => "选择要共享给可信设备的文件夹",
            PathDialogKind::BundleSourceFolder => "选择资料包来源目录",
        }
    }
}

/// 打开系统选择窗口，从系统默认的位置开始；要指定起始目录用 choose_paths_from。
pub(crate) fn choose_paths(kind: PathDialogKind) -> Result<Vec<String>, String> {
    choose_paths_from(kind, None)
}

pub(crate) fn parse_dialog_output(output: &[u8]) -> Vec<String> {
    String::from_utf8_lossy(output)
        .lines()
        .map(|line| line.trim_start_matches('\u{feff}').trim())
        .filter(|line| !line.is_empty())
        .map(ToOwned::to_owned)
        .collect()
}

#[cfg(any(target_os = "windows", test))]
const WINDOWS_START_ENV: &str = "NEKOLATTICE_DIALOG_START";

#[cfg(any(target_os = "windows", test))]
pub(crate) fn windows_dialog_script(kind: PathDialogKind) -> String {
    let prompt = kind.prompt();
    // 起始目录走环境变量传进来，路径里的引号和空格不用再转义
    let picker_script = match kind {
        PathDialogKind::Files => format!(
            r#"
Add-Type -AssemblyName System.Windows.Forms
$dialog = New-Object System.Windows.Forms.OpenFileDialog
$dialog.Multiselect = $true
$dialog.Title = '{prompt}'
if ($env:{WINDOWS_START_ENV}) {{ $dialog.InitialDirectory = $env:{WINDOWS_START_ENV} }}
if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {{
  $dialog.FileNames -join "`n"
}}
"#
        ),
        PathDialogKind::Folders
        | PathDialogKind::ReceiveFolder
        | PathDialogKind::SharedFolder
        | PathDialogKind::BundleSourceFolder => format!(
            r#"
Add-Type -AssemblyName System.Windows.Forms
$dialog = New-Object System.Windows.Forms.FolderBrowserDialog
$dialog.Description = '{prompt}'
if ($env:{WINDOWS_START_ENV}) {{ $dialog.SelectedPath = $env:{WINDOWS_START_ENV} }}
if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {{
  $dialog.SelectedPath
}}
"#
        ),
    };

    format!(
        r#"
$utf8NoBom = New-Object System.Text.UTF8Encoding -ArgumentList $false
[Console]::OutputEncoding = $utf8NoBom
$OutputEncoding = $utf8NoBom
{picker_script}
"#
    )
}

/// macOS 的选择窗口脚本。起始目录作为 osascript 的参数传进 run 处理器，不拼进脚本文本。
#[cfg(any(target_os = "macos", test))]
pub(crate) fn macos_dialog_script(kind: PathDialogKind, has_start: bool) -> String {
    let prompt = kind.prompt();
    let start = if has_start {
        " default location (POSIX file (item 1 of argv))"
    } else {
        ""
    };
    let body = match kind {
        PathDialogKind::Files => format!(
            r#"set pickedItems to choose file with prompt "{prompt}"{start} with multiple selections allowed
set outputText to ""
repeat with pickedItem in pickedItems
  set outputText to outputText & POSIX path of pickedItem & linefeed
end repeat
return outputText"#
        ),
        PathDialogKind::Folders => format!(
            r#"set pickedItems to choose folder with prompt "{prompt}"{start} with multiple selections allowed
set outputText to ""
repeat with pickedItem in pickedItems
  set outputText to outputText & POSIX path of pickedItem & linefeed
end repeat
return outputText"#
        ),
        PathDialogKind::ReceiveFolder
        | PathDialogKind::SharedFolder
        | PathDialogKind::BundleSourceFolder => format!(
            r#"set pickedItem to choose folder with prompt "{prompt}"{start}
return POSIX path of pickedItem"#
        ),
    };
    format!("on run argv\n{body}\nend run\n")
}

#[cfg(target_os = "macos")]
pub(crate) fn choose_paths_from(
    kind: PathDialogKind,
    start: Option<&Path>,
) -> Result<Vec<String>, String> {
    let start = start.and_then(existing_start_dir);
    let mut command = Command::new("osascript");
    command
        .arg("-e")
        .arg(macos_dialog_script(kind, start.is_some()));
    if let Some(start) = &start {
        command.arg(start);
    }
    let output = command
        .output()
        .map_err(|error| format!("无法打开系统选择窗口：{error}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        if stderr.contains("User canceled") || stderr.contains("-128") {
            return Ok(Vec::new());
        }
        return Err(format!("系统选择窗口失败：{}", stderr.trim()));
    }

    Ok(parse_dialog_output(&output.stdout))
}

#[cfg(target_os = "windows")]
pub(crate) fn choose_paths_from(
    kind: PathDialogKind,
    start: Option<&Path>,
) -> Result<Vec<String>, String> {
    let script = windows_dialog_script(kind);
    let mut command = Command::new("powershell");
    command.args(["-NoProfile", "-STA", "-Command", &script]);
    if let Some(start) = start.and_then(existing_start_dir) {
        command.env(WINDOWS_START_ENV, start);
    }
    let output = command
        .output()
        .map_err(|error| format!("无法打开系统选择窗口：{error}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("系统选择窗口失败：{}", stderr.trim()));
    }

    Ok(parse_dialog_output(&output.stdout))
}

#[cfg(all(not(target_os = "macos"), not(target_os = "windows")))]
pub(crate) fn choose_paths_from(
    kind: PathDialogKind,
    start: Option<&Path>,
) -> Result<Vec<String>, String> {
    let mut args = vec!["--file-selection".to_string()];
    match kind {
        PathDialogKind::Files => {
            args.push("--multiple".to_string());
            args.push("--separator=\n".to_string());
        }
        PathDialogKind::Folders => {
            args.push("--directory".to_string());
            args.push("--multiple".to_string());
            args.push("--separator=\n".to_string());
        }
        PathDialogKind::ReceiveFolder
        | PathDialogKind::SharedFolder
        | PathDialogKind::BundleSourceFolder => {
            args.push("--directory".to_string());
        }
    }
    args.push(format!("--title={}", kind.prompt()));
    if let Some(start) = start.and_then(existing_start_dir) {
        // zenity 要目录末尾带分隔符才会进到目录里面
        args.push(format!("--filename={}/", start.display()));
    }

    let output = Command::new("zenity")
        .args(args)
        .output()
        .map_err(|error| format!("无法打开系统选择窗口：{error}"))?;

    if !output.status.success() {
        return Ok(Vec::new());
    }

    Ok(parse_dialog_output(&output.stdout))
}

pub(crate) fn open_path_with_system(path: PathBuf) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    let mut command = {
        let mut command = Command::new("open");
        command.arg(&path);
        command
    };

    #[cfg(target_os = "windows")]
    let mut command = {
        let mut command = Command::new("explorer");
        command.arg(&path);
        command
    };

    #[cfg(all(not(target_os = "macos"), not(target_os = "windows")))]
    let mut command = {
        let mut command = Command::new("xdg-open");
        command.arg(&path);
        command
    };

    command
        .spawn()
        .map_err(|error| format!("无法打开 {}：{error}", path.display()))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_dialog_output_strips_utf8_bom_from_windows_stdout() {
        let output = b"\xEF\xBB\xBFI:\\\xe6\x96\x87\xe4\xbb\xb6\\asmr\\z\\16\xe5\x88\x86\xe9\x92\x9f.m4a\r\n";

        let paths = parse_dialog_output(output);

        assert_eq!(paths, vec!["I:\\文件\\asmr\\z\\16分钟.m4a"]);
    }

    #[test]
    fn windows_dialog_script_forces_utf8_stdout_for_chinese_paths() {
        let script = windows_dialog_script(PathDialogKind::Files);

        assert!(script.contains("[Console]::OutputEncoding"));
        assert!(script.contains("UTF8Encoding"));
        assert!(script.contains("$OutputEncoding"));
    }

    #[test]
    fn windows_dialog_script_uses_bundle_source_prompt() {
        let script = windows_dialog_script(PathDialogKind::BundleSourceFolder);

        assert!(script.contains("选择资料包来源目录"));
        assert!(!script.contains("选择收到的文件存到哪里"));
    }

    #[test]
    fn shared_folder_picker_does_not_ask_for_the_receive_folder() {
        let windows = windows_dialog_script(PathDialogKind::SharedFolder);
        let mac = macos_dialog_script(PathDialogKind::SharedFolder, false);

        assert!(windows.contains("选择要共享给可信设备的文件夹"));
        assert!(mac.contains("选择要共享给可信设备的文件夹"));
        assert!(!mac.contains("选择收到的文件存到哪里"));
    }

    #[test]
    fn pickers_open_at_the_start_folder_without_splicing_the_path_into_scripts() {
        let mac = macos_dialog_script(PathDialogKind::ReceiveFolder, true);
        let windows = windows_dialog_script(PathDialogKind::ReceiveFolder);

        assert!(mac.starts_with("on run argv"));
        assert!(mac.contains("default location (POSIX file (item 1 of argv))"));
        assert!(
            !macos_dialog_script(PathDialogKind::ReceiveFolder, false).contains("default location")
        );
        assert!(windows.contains("$dialog.SelectedPath = $env:NEKOLATTICE_DIALOG_START"));
    }

    #[test]
    fn start_folder_falls_back_to_the_nearest_existing_parent() {
        let root = std::env::temp_dir().join(format!("nl-dialog-start-{}", std::process::id()));
        std::fs::create_dir_all(&root).unwrap();
        let missing = root.join("not-yet").join("NekoLattice");

        assert_eq!(existing_start_dir(&missing), Some(root.clone()));
        assert_eq!(existing_start_dir(&root), Some(root.clone()));
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn default_receive_folder_is_the_nekolattice_folder() {
        assert!(default_receive_dir().ends_with("Downloads/NekoLattice"));
    }
}
