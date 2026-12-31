# Security policy / 安全报告

## Report a vulnerability

Use [GitHub private reporting](https://github.com/Hisakazu333/NekoLattice/security/advisories/new) if it is available. Otherwise, contact [@Hisakazu333](https://github.com/Hisakazu333) through a channel listed on the maintainer's profile to arrange a private conversation. Keep details out of public issues until a fix or disclosure date is agreed.

Include the app version or commit, operating system, affected feature, minimal steps to reproduce, expected and actual behavior, and impact. Redact private files, credentials, device keys and connection codes. Only test systems you are authorized to use.

The maintainer prioritizes the current development line and the latest [published release](https://github.com/Hisakazu333/NekoLattice/releases). There is no fixed support period, response-time guarantee or paid bounty program.

## 私下报告漏洞

优先使用 [GitHub 私下漏洞报告](https://github.com/Hisakazu333/NekoLattice/security/advisories/new)。入口不可用时，请通过 [@Hisakazu333](https://github.com/Hisakazu333) 个人主页列出的渠道约定私下沟通方式。修复或约定披露前，请勿在公开 Issue 中贴出细节。

请提供版本或提交、系统、受影响的操作、最短复现步骤、预期与实际结果及影响。日志和校验值有助于排查。删除凭据、设备密钥、连接码和私人文件，只在有权使用的设备上验证。

维护者优先处理当前开发分支和最新发布版的问题，负责评估、协调修复和披露。项目没有固定支持期限、响应时间承诺或付费赏金计划。

## 仿冒网站和安装包 / Impersonation sites and installers

已公开的仿冒站点可以在 [Issues](https://github.com/Hisakazu333/NekoLattice/issues) 报告。请用 `example[.]org` 这样的写法，不要附可执行文件。已知报告见 [#270](https://github.com/Hisakazu333/NekoLattice/issues/270) 与[公司官网安全中心](https://www.cuyitech.com/security/#adv-20261208)。

官方发行渠道仅限[北京醋一科技官网下载页（www.cuyitech.com/nekolattice/#download）](https://www.cuyitech.com/nekolattice/#download)与本仓库的 [GitHub Releases](https://github.com/Hisakazu333/NekoLattice/releases)（官网直链官方 GitHub Releases 安装包，两者互认）。下载后请对照官网公示的校验值与同版本 `SHA256SUMS.txt` 核对 SHA-256。校验和不能证明发布者身份。来源不明、校验不符或系统报毒时请勿运行。

Official installers are distributed only through Cuyi Technology's official website ([www.cuyitech.com/nekolattice/#download](https://www.cuyitech.com/nekolattice/#download), advisories at [www.cuyitech.com/security/](https://www.cuyitech.com/security/)) and this repository's [GitHub Releases](https://github.com/Hisakazu333/NekoLattice/releases). Verify downloaded installers against the published SHA-256 checksums and `SHA256SUMS.txt` from the same release. Do not run files from unofficial download sites (`neko-drop[.]com` or others), files with mismatched checksums, or files flagged as malware.

[安全模型](docs/dev/SECURITY.md)说明设备信任、密钥存储和中继能看到的信息。远程工作区仍属实验功能，只允许可信设备在局域网使用。
