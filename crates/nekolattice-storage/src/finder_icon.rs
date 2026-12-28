//! 访达自定义图标留下的隐藏空文件，名字是 Icon 加一个回车符。它只属于这台 Mac 的这个文件夹：
//! 当普通文件处理的话，对方会多收到一个空的 Icon，工作区里会多一个打不开的条目，
//! 所以打包、列目录和统计时都当它不存在。
use std::ffi::OsStr;

/// 访达写死的文件名。
pub const FINDER_ICON_FILE: &str = "Icon\r";

pub fn is_finder_icon(name: &OsStr) -> bool {
    name == FINDER_ICON_FILE
}
