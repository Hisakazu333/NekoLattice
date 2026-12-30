# Local Bridge 与应用适配器

如果你的程序已经知道怎样导出一份项目，可以把它写成[资料包](BUNDLE_SPEC.md)，再让同一台电脑上的 NekoLattice 发给已配对设备。接收方决定是否导入。NekoLattice 不会替你的程序打开数据库、安装插件或合并笔记。

下面以 `workspace` 资料包为例。想先在临时目录试验，请看[可运行的示例](../examples/generic-adapter/README.md)。

## 连接本机客户端

在桌面端 **AI 与应用 → 本机接入** 读取实际地址。[监听器](../../apps/desktop/src-tauri/src/local_bridge_runtime.rs)仅绑定 `127.0.0.1`，从 45921 开始尝试最多 20 个端口。端口可能随重启变化。

向该地址发送 `POST /bridge/request`。请求体是 UTF-8 JSON，包含 `kind` 和 `payload`。填写 `Content-Length`，头部上限 16 KiB，正文上限 64 KiB。大文件留在本机目录里。响应的 HTTP 状态表示这次请求是否成功送达，业务结果还要看 `status` 和动作记录。

## 申请权限

只看资料包详情时，申请 `bundle.read` 就够了。

```json
{
  "kind": "authorization.request",
  "payload": {
    "request_id": "access-demo",
    "client": {
      "client_id": "generic.adapter.sample",
      "display_name": "Generic Adapter Sample",
      "app_kind": "generic"
    },
    "requested_scopes": [
      "bundle.read"
    ],
    "reason": "Preview project files",
    "ttl_seconds": 900
  }
}
```

1. 为程序选一个固定的 `client_id`，用 1 至 80 个英文字母、数字、下划线、连字符或点组成。填好显示名和 `app_kind` 后，后续请求沿用同一个 `client` 对象。每次请求另取一个 `request_id`。
2. 收到 `pending_auth` 后，将 `authorization_code` 展示给用户，让用户在桌面端核对应用名、用途、有效期和权限，再输入授权码。不要把授权码写进日志。普通请求返回 `pending_auth` 且没有授权码时，先发 `authorization.request`。
3. 用户确认后，再请求原来的操作。授权按 `client_id`、`app_kind`、权限和到期时间匹配。授权码在本机核对，后续请求不附带这个码。

`requested_scopes` 不能为空或重复。`ttl_seconds` 可取 1 至 604800，省略时宿主使用 900 秒。期限从申请时算起，响应里的 `authorization_expires_at_ms` 给出到期时间。宿主一次只保留一个待确认申请，重复申请会替换前一个。已确认且未到期的授权可在重启后恢复，用户可以随时在 **AI 与应用** 撤销。

> [!IMPORTANT]
> `client_id` 和 `app_kind` 由本机进程自报。拥有同样字段的其他进程可能使用已有授权。不要把服务代理到局域网，也不要依赖每次写操作都会弹出确认框。[后台任务](../../apps/desktop/src-tauri/src/commands/local_bridge/queue/worker.rs)可以直接执行已授权的请求。

## 请求一览

表中省略公共字段 `request_id` 和 `client`。精确类型见 [bridge_request.rs](../../crates/nekolattice-protocol/src/bridge_request.rs)，权限检查见 [dispatch.rs](../../apps/desktop/src-tauri/src/commands/local_bridge/dispatch.rs)。

| `kind` | 所需权限 | 其他字段和结果 |
| --- | --- | --- |
| `authorization.request` | 本机用户确认 | `requested_scopes`、`reason`、可选 `ttl_seconds` |
| `devices.list` | `device.read` | 提供 `trusted_only: true`。宿主返回已配对设备，另有 `bundle.read` 时附带暂存摘要。 |
| `transfer.status` | `transfer.status.read` | 当前传输状态，没有任务时可能为空。 |
| `bundle.detail` | `bundle.read` | `staged_bundle_id`。查看导入计划、冲突和凭据状态。 |
| `bundle.send` | `bundle.send` | `bundle_root`、`bundle_type`、`target_device_id`、`require_trusted_device`。目标是本机已配对的设备。 |
| `bundle.import` | `bundle.import.request` | `staged_bundle_id`，可指定 `expected_bundle_type` 和 `conflict_strategy`。 |
| `bundle.rollback` | `bundle.import.request` | `bundle_id`。只撤回请求入队时对应的那次导入。 |
| `events.poll` | 对应事件的读取或操作权限 | `after_event_id`、`action_request_id`、`limit`、`timeout_ms` 均可省略。[工作区通知](#监听远程修改)需要显式开启。 |
| `actions.results` | 对应操作权限 | 可按 `action_request_id` 查询，或指定 `after_claimed_at_ms` 和 `limit`。 |

## 发送与查询结果

发送需要 `bundle.send` 权限。把示例中的目标 ID 换成 `devices.list` 实际返回的值。

`bundle_root` 必须是[通过协议校验的相对路径](../../crates/nekolattice-protocol/src/bridge_request.rs)，使用正斜杠，不能包含 `..`、盘符或前导 `./`。[发送前检查](../../apps/desktop/src-tauri/src/commands/local_bridge/queue/preflight.rs)按**桌面进程的工作目录**查找这个目录。终端里能读到的相对路径，打包后的桌面端未必能读到。无法确定双方的工作目录时，先从桌面端选择文件夹发送。

```json
{
  "kind": "bundle.send",
  "payload": {
    "request_id": "demo-send",
    "client": {
      "client_id": "generic.adapter.sample",
      "display_name": "Generic Adapter Sample",
      "app_kind": "generic"
    },
    "target_device_id": "paired-example",
    "bundle_root": "target/adapter-demo/exports/project-1",
    "bundle_type": "workspace",
    "require_trusted_device": true
  }
}
```

`pending_runtime` 表示请求已入队。文件可能还没发出。发送前宿主会检查目录、清单、类型和目标设备。敏感类型必须要求可信设备。发送端拿到的是传输结果，接收端的导入是另一次独立操作。

```json
{
  "kind": "actions.results",
  "payload": {
    "request_id": "status-1",
    "client": {
      "client_id": "generic.adapter.sample",
      "display_name": "Generic Adapter Sample",
      "app_kind": "generic"
    },
    "action_request_id": "demo-send",
    "after_claimed_at_ms": null,
    "limit": 10
  }
}
```

`status-1` 是查询本身的标识，`demo-send` 才是正在跟踪的动作。在 `action_results` 里优先读 `lifecycle_status`。`queued`、`running` 表示仍在处理，`succeeded`、`failed`、`conflict`、`cancelled` 表示已经结束。保留原始 `status` 和失败原因用于诊断。应用不需要知道宿主的暂存路径或导入凭据路径。

### 请求超时

发送、导入或撤回前，先存下动作标识和正文。HTTP 超时后先查询结果。宿主仍保有对应队列项或结果时，同一调用方、动作类型、`request_id` 和相同内容会返回已有记录。沿用标识却改了目标、类型、路径或冲突策略时，响应为 `conflict`。

队列和结果各有 128 项的内存上限。重启或记录被淘汰后，查询为空不代表操作从未发生。先核对对端或导入凭据，再决定是否发起新操作。参见[重试测试](../../apps/desktop/src-tauri/src/commands/tests/bridge_idempotency.rs)。

### 轮询事件

```json
{
  "kind": "events.poll",
  "payload": {
    "request_id": "watch-1",
    "client": {
      "client_id": "generic.adapter.sample",
      "display_name": "Generic Adapter Sample",
      "app_kind": "generic"
    },
    "after_event_id": null,
    "action_request_id": "demo-send",
    "limit": 20,
    "timeout_ms": 15000
  }
}
```

- `events.poll` 和 `actions.results` 的 `limit` 均为 1 至 100，宿主默认 50。轮询的 `timeout_ms` 为 0 至 30000。客户端请求超时应长于等待时间。
- [事件](../../crates/nekolattice-protocol/src/bridge_event.rs)包括 `transfer.updated`、`bundle.received`、`bundle.send.preflight` 和 `action.updated`。用户授予的权限决定可见范围。指定 `action_request_id` 可跟踪一个动作。收到终态后查询 `actions.results`。
- 下一次把 `events_next_after_id` 传作 `after_event_id`。若 `events_has_more` 为真，先读完已有页面。`events_cursor_state` 为 `empty`、`ok` 或 `missing`。游标已失效或不在当前可见范围时，从无游标的快照重读，再按动作 ID 对账。
- 宿主最多保留 256 个内存事件。`events_visible_first_id`、`events_visible_last_id` 和 `events_visible_count` 只描述当前调用方可见的记录。重启后清空。

### 监听远程修改

编辑器可以在本机共享的文件被远程修改后，提示用户重新载入。先按[申请权限](#申请权限)发送 `authorization.request`，把 `requested_scopes` 设为 `["workspace.changes.read"]`。用户在 **AI 与应用** 确认「工作区变更通知」后，用同一组应用标识轮询。

```json
{
  "kind": "events.poll",
  "payload": {
    "request_id": "watch-workspace-1",
    "client": {
      "client_id": "generic.adapter.sample",
      "display_name": "Generic Adapter Sample",
      "app_kind": "generic"
    },
    "include_workspace_changes": true,
    "timeout_ms": 15000
  }
}
```

假设共享目录下的 `notes/draft.md` 被远程改名，响应的 `events` 数组中会有这样一项。

```json
{
  "kind": "workspace.changed",
  "payload": {
    "event_id": "workspace:1798246800123:7",
    "operation": "rename",
    "previous_path": "notes/draft.md",
    "path": "notes/review.md",
    "changed_at_ms": 1798246800123
  }
}
```

- `path` 相对于共享方选定的根目录，分隔符为 `/`。只给对端开放了 `notes` 子目录时，路径仍包含 `notes/`。只有 `rename` 带 `previous_path`。其他操作为 `save`、`upload`、`create_directory`、`delete`。
- 只有通过远程工作区完成的修改才会通知。上传在文件保存成功后通知一次。读取、写入临时分块、版本冲突、拒绝请求和本地编辑不产生事件。
- A text save emits `save` when it creates a file or changes its contents. A retry that finds the requested content already present still succeeds and is audited, without a second change event.
- 每次轮询都要传 `include_workspace_changes: true`，省略时保留旧客户端的事件集合。不要指定 `action_request_id`。已有的传输权限不会自动获得工作区通知。
- 权限覆盖本机工作区，不限某台对端设备。事件含文件名，不含文件正文、绝对路径或设备标识。它不授予文件读写权。授权前已入队的变更不会补发，即便它与授权发生在同一毫秒。撤销或到期后需重新申请。
- 按[轮询事件](#轮询事件)保存游标。宿主重启或游标失效时，请用应用自身已有的文件权限重新检查文件。用户有未保存的编辑时先提示比较差异。

[变更来源](../../crates/nekolattice-service/src/workspace/changes.rs) · [事件权限和撤销测试](../../apps/desktop/src-tauri/src/commands/tests/bridge_workspace_changes.rs)

## 导入与撤回

在**接收端**申请 `bundle.read` 和 `bundle.import.request`。用实际暂存 ID 请求 `bundle.detail`。默认 `reject` 遇冲突即停止。让用户选定 `rename` 或 `skip_conflicts` 后，用新的请求 ID 再申请导入。

```json
{
  "kind": "bundle.import",
  "payload": {
    "request_id": "import-1",
    "client": {
      "client_id": "generic.adapter.sample",
      "display_name": "Generic Adapter Sample",
      "app_kind": "generic"
    },
    "staged_bundle_id": "sample_workspace_fragment",
    "expected_bundle_type": "workspace",
    "conflict_strategy": "reject"
  }
}
```

结果包含所用策略、`skipped_file_count`、`has_import_receipt`、`rollback_file_count` 和 `can_request_rollback`。导入目标是桌面端自己的导入区。第三方程序如果还要导入自己的数据目录，需要单独的权限和恢复方案。

发出 `bundle.rollback` 前先查 `bundle.detail`。只有 `can_request_rollback` 为真时才显示操作。用户确认之前或请求排队期间，文件和导入记录仍可能变化。若结果为 `bundle_rollback_blocked`，检查 `rollback_blocking_reason`，不要自动重试。

| 原因 | 建议处理 |
| --- | --- |
| `imported_file_modified`、`imported_file_unverified` | 文件有改动或无法核验，请用户检查导入区。 |
| `destination_missing`、`imported_file_missing` | 目录或文件缺失。不能据此认定撤回成功。 |
| `receipt_unverified` | 缺少可核验的记录，保留文件。 |
| `import_changed` | 同名资料包有了新的导入记录。重新获取详情，请用户确认。 |
| `no_imported_files`、`already_rolled_back` | 这次没有写入文件，或已经撤回。 |

桌面端的导入记录标识和本机路径不会随 `bundle.detail` 返回。

```json
{
  "kind": "bundle.rollback",
  "payload": {
    "request_id": "undo-1",
    "client": {
      "client_id": "generic.adapter.sample",
      "display_name": "Generic Adapter Sample",
      "app_kind": "generic"
    },
    "bundle_id": "sample_workspace_fragment"
  }
}
```

查询 `rolled_back_file_count` 和 `rollback_blocking_reason`。详见[冲突处理和撤回限制](BUNDLE_SPEC.md#从收到文件到撤回)。

## 适配器如何描述自己的能力

示例工具还定义了两种本地配置文件。它们用于校验和生成计划，不会让桌面端自动执行第三方命令。

| 文件 | 必填内容 |
| --- | --- |
| `nekolink.adapter.v1` | `adapter_id`、`display_name`、`app_kind`、`client`、`bridge`、`runtime`、`transactions`、`bundle_types`、`security` |
| `nekolink.adapter.app_manifest.v1` | `app_id`、`display_name`、`app_kind`、`adapter_id`、`resources`、`safety` |

`runtime` 逐项给出 `export_bundle`、`import_bundle` 和 `rollback_import` 的命令名与参数数组。按 `argv` 调用，工作目录为 `adapter_root`。命令只用程序名，避免绝对路径、Shell 命令和字符串拼接。`transactions` 要求预演、冲突处理、导入凭据和按凭据撤回。迁移策略可选 `manual_only` 或 `adapter_managed`。

下面是一条 `resources` 记录。逻辑资源名由应用解析，清单里不应出现某台电脑的真实目录。

```json
{
  "resource_id": "workspace.default",
  "bundle_type": "workspace",
  "display_name": "Workspace",
  "direction": "both",
  "logical_source": "app.workspace.selected",
  "logical_target": "adapter.workspace",
  "permission_scope": "workspace.import",
  "export_action": "export_bundle",
  "import_action": "import_bundle",
  "rollback_action": "rollback_import",
  "sensitive": true,
  "requires_trusted_device": true,
  "conflict_strategies": [
    "reject",
    "rename",
    "skip_conflicts"
  ],
  "migration_policy": "manual_only"
}
```

导出会话时先移除服务商令牌和账号标识。导出项目只包含用户选中的文件，排除密钥目录。技能包不附带自动执行权限。`skill`、`session`、`workspace` 和 `agent_profile` 都要声明 `sensitive: true` 和 `requires_trusted_device: true`。

完整配置可用[示例工具](../examples/generic-adapter/README.md)生成并验证。示例的 `next_action` 属于工具返回值，不能拿它当作宿主保证提供的接口字段。
