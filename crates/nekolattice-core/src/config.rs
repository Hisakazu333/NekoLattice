#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ReceivePolicy {
    AlwaysAsk,
    AutoAcceptTrusted,
    BlockAll,
}

/// 跨网收件模式：默认关闭；Direct 纯打洞直连（零第三方）；Relay 经 n0 公共中继（仅密文，可见元数据）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum IrohReceiveMode {
    Off,
    Direct,
    Relay,
}

impl IrohReceiveMode {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Off => "off",
            Self::Direct => "direct",
            Self::Relay => "relay",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "off" => Some(Self::Off),
            "direct" => Some(Self::Direct),
            "relay" => Some(Self::Relay),
            _ => None,
        }
    }
}

/// 远程工作区被控端设置：默认全部关闭。配对不代表允许远程访问；
/// 共享文件夹只能在本机选择，远程终端需要单独开启。
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct RemoteAccessHostConfig {
    pub enabled: bool,
    pub shared_root: Option<String>,
    pub terminal_enabled: bool,
}

impl RemoteAccessHostConfig {
    /// 切换总开关。关闭时同时撤销远程终端授权：重新开启远程工作区不会
    /// 免确认地恢复终端，用户必须再次单独开启并确认。
    pub fn set_enabled(&mut self, enabled: bool) {
        self.enabled = enabled;
        if !enabled {
            self.terminal_enabled = false;
        }
    }

    /// 终端只能在总开关开启时授权；用于读取旧配置文件时修正
    /// 「总开关关闭但终端仍记为开启」的组合。
    pub fn normalized(mut self) -> Self {
        if !self.enabled {
            self.terminal_enabled = false;
        }
        self
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AppConfig {
    pub device_name: String,
    pub receive_dir: String,
    pub receive_port: u16,
    pub launch_at_login: bool,
    pub tray_enabled: bool,
    pub discovery_enabled: bool,
    pub receive_policy: ReceivePolicy,
    /// 发送限速（KB/s），0 = 不限
    pub send_limit_kbps: u32,
    /// 仅按用户明确选择的天数清理传输记录。None 只保留条数限制。
    pub history_retention_days: Option<u16>,
    /// 接收后按发送设备名归档到子目录
    pub organize_receive_by_device: bool,
    /// 跨网收件（iroh）：off / direct / relay
    pub iroh_receive_mode: IrohReceiveMode,
    /// 远程工作区被控端：默认关闭
    pub remote_access: RemoteAccessHostConfig,
}

/// 默认收件文件夹：直接放在用户主目录下，跟产品同名。
pub const DEFAULT_RECEIVE_DIR: &str = "~/NekoLattice";
/// 上一个默认收件文件夹（放在「下载」里）。配置里仍停在这里的，读取时换成新的默认值。
pub const PREVIOUS_DEFAULT_RECEIVE_DIR: &str = "~/Downloads/NekoLattice";
/// 品牌迁移前的默认收件文件夹：配置里原样保留着它，说明用户从没改过，读取时换成新的默认值。
pub const LEGACY_DEFAULT_RECEIVE_DIR: &str = "~/Downloads/NekoDrop";

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            device_name: "这台电脑".to_string(),
            receive_dir: DEFAULT_RECEIVE_DIR.to_string(),
            receive_port: 45821,
            launch_at_login: false,
            tray_enabled: false,
            discovery_enabled: true,
            receive_policy: ReceivePolicy::AlwaysAsk,
            send_limit_kbps: 0,
            history_retention_days: None,
            organize_receive_by_device: false,
            iroh_receive_mode: IrohReceiveMode::Off,
            remote_access: RemoteAccessHostConfig::default(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fully_enabled() -> RemoteAccessHostConfig {
        RemoteAccessHostConfig {
            enabled: true,
            shared_root: Some("/shared".to_string()),
            terminal_enabled: true,
        }
    }

    #[test]
    fn turning_remote_access_off_revokes_the_terminal_grant() {
        let mut config = fully_enabled();

        config.set_enabled(false);
        assert!(!config.terminal_enabled);
        assert_eq!(config.shared_root.as_deref(), Some("/shared"));

        // 重新开启总开关不会免确认地恢复终端。
        config.set_enabled(true);
        assert!(config.enabled);
        assert!(!config.terminal_enabled);
    }

    #[test]
    fn turning_remote_access_on_keeps_an_existing_terminal_grant() {
        let mut config = fully_enabled();
        config.set_enabled(true);
        assert!(config.terminal_enabled);
    }

    #[test]
    fn normalized_drops_terminal_grant_while_disabled() {
        let stale = RemoteAccessHostConfig {
            enabled: false,
            ..fully_enabled()
        };
        assert!(!stale.normalized().terminal_enabled);
        assert!(fully_enabled().normalized().terminal_enabled);
    }
}
