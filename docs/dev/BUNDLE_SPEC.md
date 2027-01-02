# 资料包格式 v1

[English](BUNDLE_SPEC.en.md)

一个资料包就是一个目录。以[工作区样例](../bundle-samples/workspace-fragment/)为例，真正要交给应用的只有 `workspace.json` 和 `notes.md` 两个文件，共 279 字节。根目录下的三份说明文件供接收端校验和预览，不计入这个数字。

```text
workspace-fragment/
├── bundle.json
├── checksums.json
├── permissions.json
└── files/
    ├── notes.md
    └── workspace.json
```

想从桌面端发送或撤回，见[资料包使用说明](../guides/bundles.md)。自己写导出工具，可以先复制一份样例到临时目录，修改内容后重新计算字节数和摘要。

## bundle.json

```json
{
  "schema": "nekolink.bundle.v1",
  "bundle_id": "sample_workspace_fragment",
  "bundle_type": "workspace",
  "display_name": "draft_workspace_fragment",
  "source_app": "Generic Agent App",
  "created_at": "2026-06-16T00:00:00Z",
  "sender": {
    "device_id": "neko-device-sample",
    "device_name": "Sample Device",
    "fingerprint": "sha256:sample"
  },
  "compatibility": {
    "min_nekolink_version": 1,
    "required_capabilities": ["bundle_transfer"]
  },
  "summary": {
    "file_count": 2,
    "total_bytes": 279
  },
  "files": [
    {
      "path": "files/workspace.json",
      "size": 153,
      "sha256": "f2c30d5f88b0fb555c12e93eda83cd00d6c925b751d7f405edb4745e51a0dfa9",
      "role": "manifest"
    },
    {
      "path": "files/notes.md",
      "size": 126,
      "sha256": "76af86c10b9ea8acdb190a1bfd92f12c41c9e9c1953992f1c1683d631010dac4",
      "role": "payload"
    }
  ]
}
```

- `schema` 固定为 `nekolink.bundle.v1`。`bundle_id` 会用作暂存目录名，建议只用字母、数字、下划线和连字符。暂存时按[跨平台文件名规则](../../crates/nekolattice-protocol/src/transfer.rs)检查单个目录名。拒绝空值、首尾空白、路径分隔符、`..`、设备保留名和内部凭据目录名。
- `display_name`、`source_app`、`created_at` 和 `sender` 中各项不能为空。导出时使用 UTC 时间。`sender` 来自包内声明，判断对端身份应使用[传输会话](SECURITY.md#identity-and-pairing)。
- `compatibility.min_nekolink_version` 必须大于零，`required_capabilities` 不能为空。导入程序还需要判断自己是否支持业务数据的版本。
- `files` 每项都要给出路径、字节数、64 位十六进制 SHA-256 和非空的 `role`。`summary` 中的个数与总字节数必须和列表一致。

## 类型与权限

| `bundle_type` | 声明的用途 | 参考样例 |
| --- | --- | --- |
| `skill` | `skill.install` | [技能文件](../bundle-samples/skill-basic/) |
| `session` | `session.import` | [脱敏会话](../bundle-samples/session-summary/) |
| `workspace` | `workspace.import` | [工作区片段](../bundle-samples/workspace-fragment/) |
| `agent_profile` | `agent_profile.import` | [Agent 配置](../bundle-samples/agent-profile/) |
| `config_snapshot` | `config.import` | [配置快照](../bundle-samples/config-snapshot/) |

`workspace` 类型只包含一份文件副本。收到这个包不会授予[远程工作区](REMOTE_WORKSPACE.md)权限。上述用途也不会授予本机应用调用 [Local Bridge](ADAPTER_SPEC.md) 的权限。

### permissions.json

```json
{
  "requested_scopes": ["workspace.import"],
  "writes": [
    {
      "target": "agent.workspaces",
      "mode": "manual_import"
    }
  ],
  "secrets": {
    "contains_secrets": false,
    "redacted_fields": []
  }
}
```

`requested_scopes` 至少要有一项，取值见上表。`writes[].target` 是应用约定的逻辑位置，不能填写本机路径。`mode` 支持 `create_only` 和 `manual_import`。缺少 `permissions.json` 或 `contains_secrets` 为 `true` 时只能保存。

导出程序要自行移除凭据、私钥、Cookie 和私人路径。`redacted_fields` 可列出已移除的字段名。把 `contains_secrets` 写成 `false` 不会触发内容扫描。

### checksums.json

```json
{
  "algorithm": "sha256",
  "files": {
    "files/workspace.json": "f2c30d5f88b0fb555c12e93eda83cd00d6c925b751d7f405edb4745e51a0dfa9",
    "files/notes.md": "76af86c10b9ea8acdb190a1bfd92f12c41c9e9c1953992f1c1683d631010dac4"
  }
}
```

`algorithm` 固定为 `sha256`。索引里的路径与摘要要逐项等于 `bundle.json` 中的值。摘要针对文件的原始字节，行尾从 LF 改成 CRLF 也会改变结果。校验成功只能说明内容与清单一致，v1 没有独立的发布者签名。

## 哪些目录会被拒绝

[目录检查](../../crates/nekolattice-storage/src/bundle/detect.rs)逐项读取清单、校验索引和实际文件。

- 根目录只放 `bundle.json`、`checksums.json`、可选的 `permissions.json` 和 `files/`。实际内容必须是 `files/` 下的普通文件。漏列、多列、长度不符、校验失败或符号链接都会导致校验失败。
- 路径使用正斜杠。禁止绝对路径、空片段、`.`、`..`、反斜杠、控制字符、Windows 保留名、以空格或点结尾的片段，以及 `< > : " | ? *`。完整规则见[路径校验](../../crates/nekolattice-protocol/src/transfer.rs)。
- [协议类型](../../crates/nekolattice-protocol/src/bundle.rs)无法识别的类型、版本或权限不能导入。应用有自己的数据格式时，还要在读取前检查内容。

## 从收到文件到撤回

**接收。** 普通文件协议把目录传到接收端。校验后，[传输服务](../../crates/nekolattice-service/src/bundle_staging.rs)按会话类型决定能否暂存。`legacy_plain` 只保留普通文件。除 `config_snapshot` 外的四类包还要求已认证的加密会话，否则会返回 `sensitive_bundle_requires_authenticated_session`。TCP 和 iroh 适用相同规则。公共 n0 中继转发密文，可见 IP 和连接时间等元数据。

**暂存。** [手动打包](../../crates/nekolattice-storage/src/bundle/manual.rs)遇到同名输出时会失败，已排队的副本保持原样。[接收暂存](../../crates/nekolattice-storage/src/bundle/staging.rs)先复制到独立目录，核对清单、权限和文件后再发布。如果输入目录已经是目标暂存目录，则直接返回校验过的结果。

收到相同 `bundle_id` 时，新副本就绪后才会替换旧副本。替换失败会尝试恢复原目录。恢复时遇到新的同名目录，或无法确认旧目录的内容时，旧目录保留在 `.stage-*/previous/` 中，需手动检查。

[清理命令](../../apps/desktop/src-tauri/src/commands/bundles.rs)按暂存目录的修改时间清理超过 14 天的项目。目录名与清单里的 `bundle_id` 不一致时跳过，不会转去删除同名的新副本。不要把暂存区当作长期存储。

**导入。** 桌面端仅写入自己的导入区。实际导入到另一款应用仍由该应用负责。[导入实现](../../crates/nekolattice-storage/src/bundle/import.rs)支持以下三种策略。

| 策略 | 目标已存在时 | 写入方式 |
| --- | --- | --- |
| `reject`（默认） | 拒绝导入 | 写到临时目录，完成后改名 |
| `rename` | 另选目录 | 写到临时目录，完成后改名 |
| `skip_conflicts` | 跳过同名文件 | 先校验副本，再逐个移入空闲路径。目标在复制期间被占用时停止。 |

**导入凭据**

桌面端列清单时，文件信息未变化可在 60 秒内复用校验结果。内存里最多保存 2,048 项。修改时间距现在不足 2 秒或晚于当前时间的文件会重新校验，以免漏掉同一时刻写入的等长修改。导入、撤回和过期清理都重新校验文件。

每次导入在 `.nekodrop_import_receipts` 中写入一条[本机记录](../../crates/nekolattice-storage/src/bundle/receipt.rs)。`nekodrop.bundle.import_receipt.v2` 保存实际写入路径的 SHA-256、跳过的路径和本次创建的目录。旧版 v1 凭据仍可查看，不能用当前文件的摘要补作导入时的校验值。传输中的 `nekolink.bundle.v1` 格式不变。遇到损坏的记录，清单会跳过这条记录和同一资料包更早的凭据，避免撤回旧版本。其他包仍可操作。

**撤回**

[撤回操作](../../crates/nekolattice-storage/src/bundle/rollback.rs)先检查整份清单。文件缺失、内容变更、路径经过链接或凭据无法确认时停止。检查通过后，应用把文件移入临时目录复核，再把凭据的扩展名改为 `.rolled-back`。同名文件后来重新出现也不会让这张凭据再次生效。清理只移除本次创建且仍为空的目录。

复核失败时，应用尝试把文件移回原位。若原位置已被其他程序占用，按错误消息里的路径找回临时副本。此操作不保证在断电或进程被强制终止后自动恢复。

## 验证样例

从仓库根目录运行测试。第一条会重新计算[五份样例](../bundle-samples/index.json)中每个文件的摘要。

```sh
node --test apps/desktop/test/bundleSamples.test.mjs
cargo test -p nekolattice-protocol bundle
cargo test -p nekolattice-storage bundle
cargo test -p nekolattice-service bundle_staging
```
