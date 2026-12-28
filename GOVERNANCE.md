# 项目治理

[贡献指南](CONTRIBUTING.zh-CN.md) · [Contributing](CONTRIBUTING.md) · [安全报告](SECURITY.md)

NekoLattice 由 [@Hisakazu333](https://github.com/Hisakazu333) 维护。任何人都可以提交问题、发起讨论、Fork、提交 PR 或参与评审。上游仓库的写入、合并、权限管理和发布由所有者负责。通过 CI 后仍需所有者决定是否合并。

贡献者保留自己的版权，按 [Apache-2.0](LICENSE) 提供贡献。参与自愿、无薪，不产生雇佣、股权、未来报酬或写权限的承诺。

## 一个补丁如何进入发布版

1. 社区贡献者在自己的 Fork 上开发。小修正可以直接提 PR。影响协议、依赖、权限、安全或发布的变更先与所有者讨论兼容性和范围。
2. 每项工作用一个主题分支，向 `develop` 发起 PR。文档和紧急修复也遵循这条规则。提交人说明来源、影响、测试结果和未验证的部分。
3. 所有者检查代码与 CI，必要时邀请其他人评审，再决定修改、合并或关闭。维护者自己的 PR 同样经过 CI。自审不计作独立评审。
4. 日常 PR 默认 squash，合并后删除主题分支。长期分支只有 `develop` 和 `main`。
5. 所有者从 `develop` 向 `main` 提发布 PR。发布前核对版本号、发布说明、测试结果和已知限制。由所有者创建版本标签，官方工作流生成安装包和校验清单。

发布 PR 只用 **Create a merge commit**。这样 Git 会记住每次发布包含的 `develop` 提交，下次只比较之后的改动。禁止对共享分支强推或重置。

核对发布范围前，先运行 `git fetch origin main develop`。

- 用 `git diff --stat origin/main...origin/develop` 查看待发布的改动。
- 用 `git log --first-parent --oneline origin/main` 查看发布记录。
- GitHub 显示 `develop` 落后时，用 `git log --oneline origin/develop..origin/main` 核对。若只列出发布合并提交，无需反向同步。

## 评审外部代码

- 在没有发布凭据的隔离环境运行外部 PR。首次贡献者需要批准运行时，先读工作流和安装脚本。
- 使用 `pull_request` 和最小令牌权限。不要在有写权限的 `pull_request_target` 作业或受信自托管 Runner 上运行外部代码。外部 PR 不得直接发布官方安装包。
- 涉及配对、文件系统、远程执行、网络协议、更新与发布的变更要做安全评审。核对授权和撤销、出错后的状态、敏感信息、依赖来源及平台差异。
- 仅所有者可管理发布凭据、分支保护和 Actions 设置。不要授权机器人、自动合并或合并队列替代人工合并。

## 供所有者核对的仓库设置

下面列的是预期配置。请在 GitHub 后台核实实际值，记录未满足的项。`CODEOWNERS` 只用于请求评审。

- [ ] 只有所有者有写入、维护或管理权限。外部账号能 Fork、提 PR，不能直接推送、合并或发布。
- [ ] `main` 和 `develop` 要求 PR 和 **Build and Test** 成功，禁止删除、强推和外部绕过。`main` 只允许合并提交，关闭 **Require linear history**。
- [ ] 保留所有者评审请求。不要求唯一所有者批准自己发起的 PR。
- [ ] `v*` 标签和发布权限仅供所有者及获授权的官方工作流使用。凭据仅在发布时可用。
- [ ] Actions 默认最小权限。默认关闭创建、批准 PR 的权限，单独评估确有需要的自动化。外部贡献者的运行审批已核实。
- [ ] 自动合并和自动 Merge Queue 已关闭。
- [ ] 若 GitHub 支持，已启用并验证私下漏洞报告入口。

## Governance in brief

Contributions are voluntary and unpaid. Anyone can propose or review a change. Only [@Hisakazu333](https://github.com/Hisakazu333) may merge upstream, manage access or publish a release. Topic PRs target `develop`. Release PRs go from `develop` to `main` using **Create a merge commit**. A release alone does not require a PR back to `develop`. Keep shared history intact and run fork code without privileged credentials.
