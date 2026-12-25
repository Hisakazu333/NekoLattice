//! 「关于」里的外部链接：只认几页固定的项目页面，在系统默认浏览器里打开。
//! 前端不能传任意网址进来；发布页的版本标签只允许字母、数字和 `.-_`。

use super::open_path_with_system;
use std::path::PathBuf;

const PROJECT_URL: &str = "https://github.com/Hisakazu333/NekoLattice";

fn project_page_url(page: &str, tag: Option<&str>) -> Result<String, String> {
    let url = match page {
        "home" => PROJECT_URL.to_string(),
        "releases" => format!("{PROJECT_URL}/releases"),
        "release" => {
            let tag = tag
                .map(str::trim)
                .filter(|tag| {
                    !tag.is_empty()
                        && tag.len() <= 64
                        && tag
                            .chars()
                            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
                })
                .ok_or_else(|| "版本标签无效".to_string())?;
            format!("{PROJECT_URL}/releases/tag/{tag}")
        }
        "third_party_notices" => format!("{PROJECT_URL}/blob/main/THIRD_PARTY_NOTICES.md"),
        "contributing" => format!("{PROJECT_URL}/blob/main/CONTRIBUTING.md"),
        _ => return Err("未知的项目页面".to_string()),
    };
    Ok(url)
}

#[tauri::command(async)]
pub fn open_project_page(page: String, tag: Option<String>) -> Result<(), String> {
    let url = project_page_url(&page, tag.as_deref())?;
    open_path_with_system(PathBuf::from(url))
}

#[cfg(test)]
mod tests {
    use super::project_page_url;

    #[test]
    fn only_fixed_project_pages_can_be_opened() {
        assert_eq!(
            project_page_url("home", None).unwrap(),
            "https://github.com/Hisakazu333/NekoLattice"
        );
        assert_eq!(
            project_page_url("release", Some("v0.1.2")).unwrap(),
            "https://github.com/Hisakazu333/NekoLattice/releases/tag/v0.1.2"
        );
        assert!(project_page_url("https://example.com", None).is_err());
        assert!(project_page_url("release", None).is_err());
        assert!(project_page_url("release", Some("v1;rm -rf /")).is_err());
        assert!(project_page_url("release", Some("../../evil")).is_err());
        assert!(project_page_url("release", Some("v1 --flag")).is_err());
    }
}
