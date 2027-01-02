# 用 Node.js 导出和导入资料包

[English](README.en.md)

这个[示例程序](generic-adapter.mjs)演示笔记应用如何打包一个项目、预览导入结果，再根据凭据撤回。前四节只读写本机文件，无需启动桌面端。用仓库支持的 Node.js 版本，在仓库根目录运行命令。

请把输出目录放在源目录之外。`export` 发现同名目录会停止。重复运行时换一个 `--bundle-id`，并同步修改后续命令里的路径。

## 1. 导出两份文件

```sh
node docs/examples/generic-adapter/generic-adapter.mjs export --source docs/bundle-samples/workspace-fragment/files --output target/adapter-demo/exports --bundle-id project-1 --type workspace --name Draft
```

```json
{
  "bundle_root": "target/adapter-demo/exports/project-1",
  "bundle_id": "project-1",
  "bundle_type": "workspace",
  "file_count": 2,
  "total_bytes": 279
}
```

打开输出目录，可以看到 `bundle.json`、`checksums.json`、`permissions.json` 和 `files/`。把这三份 JSON 和[现成的样例](../../bundle-samples/workspace-fragment/)对照一下。两次导出的包 ID 和时间可能不同，原文件不变时，字节数和摘要应相同。

示例跳过以点开头的名字。`--strip-field account.token` 可以删除 JSON 对象里的指定字段，可重复传入。它不会清理任意文本或检查链接指向哪里。请只选自己检查过、没有符号链接的目录。`--contains-secrets true` 只会标记包内有敏感信息，不会删掉这些信息。

## 2. 先预览，再写入

```sh
node docs/examples/generic-adapter/generic-adapter.mjs import-target --bundle-root target/adapter-demo/exports/project-1 --target-root target/adapter-demo/app --type workspace --conflict-strategy reject --dry-run true
```

首次运行应看到 `plan.state` 为 `would_import`，预计写入 2 个文件，`receipt_path` 为 `null`。这一步会检查清单、权限、大小和摘要，不创建目标目录。

```sh
node docs/examples/generic-adapter/generic-adapter.mjs import-target --bundle-root target/adapter-demo/exports/project-1 --target-root target/adapter-demo/app --type workspace --conflict-strategy reject
```

成功时 `status` 为 `imported`。记下输出的 `receipt_path`。再运行上一条带 `--dry-run true` 的命令，结果应变成 `would_conflict`。改用 `--conflict-strategy rename` 会选择新目录，`skip_conflicts` 会保留同名文件。预览还可能返回 `would_skip` 或 `cannot_import`。

## 3. 撤回这次导入

将下面的 `RECEIPT_PATH` 替换为上一步的实际凭据路径，保留引号。

```sh
node docs/examples/generic-adapter/generic-adapter.mjs rollback-target --receipt "RECEIPT_PATH"
```

未修改过的样例会返回 `rolled_back` 和 `removed_file_count: 2`。导出的包仍在 `target/adapter-demo/exports/project-1`。

`rollback-target` 使用示例程序自己的凭据。它会检查目标位置和文件类型，并核对凭据里保存的摘要。文件丢失或内容有变时，先处理 `imported_file_missing_changed_or_not_file`。

没有原始摘要的记录不能自动撤回。同一条凭据只能用一次，重复提交会返回 `already_rolled_back`。如果看到 `rollback_interrupted`，请先检查目标目录里剩下的文件。

桌面端的 [`bundle.rollback`](../../dev/ADAPTER_SPEC.md#导入与撤回)只处理 NekoLattice 导入区里的文件。它也会核对文件内容，详见[撤回导入](../../guides/bundles.md#撤回导入)。

## 4. 声明应用能做什么

给笔记应用声明一种可双向传输的资源。下面的重定向会写入两个 UTF-8 JSON 文件，示例用的是 macOS 或 Linux shell。

```sh
node docs/examples/generic-adapter/generic-adapter.mjs descriptor --type workspace --capability both > target/adapter-demo/adapter.json
node docs/examples/generic-adapter/generic-adapter.mjs validate-descriptor --descriptor target/adapter-demo/adapter.json
node docs/examples/generic-adapter/generic-adapter.mjs app-manifest --descriptor target/adapter-demo/adapter.json --app-id demo.notes --name Notes > target/adapter-demo/app.json
node docs/examples/generic-adapter/generic-adapter.mjs validate-app-manifest --manifest target/adapter-demo/app.json --descriptor target/adapter-demo/adapter.json
node docs/examples/generic-adapter/generic-adapter.mjs resource-plan --manifest target/adapter-demo/app.json --resource-id workspace.default --action export --bundle-id project-1
```

`adapter.json` 描述支持的资料包类型、权限、可执行动作和冲突策略。`app.json` 把一条逻辑资源 `workspace.default` 映射到这些动作。`resource-plan` 可以把 `export` 换成 `import` 或 `rollback` 来查看不同操作需要的能力。

`workflow` 只打印步骤。先看如何发送已存在的资料包，再看从导出到撤回的完整顺序。

```sh
node docs/examples/generic-adapter/generic-adapter.mjs workflow --mode roundtrip --bundle-root target/adapter-demo/exports/project-1 --target-device-id paired-example --staged-bundle-id project-1 --type workspace --conflict-strategy rename
node docs/examples/generic-adapter/generic-adapter.mjs workflow --mode full-loop --app-manifest target/adapter-demo/app.json --resource-id workspace.default --source docs/bundle-samples/workspace-fragment/files --output target/adapter-demo/exports --bundle-id project-1 --name Draft --target-device-id paired-example --staged-bundle-id project-1
node docs/examples/generic-adapter/generic-adapter.mjs workflow --mode rollback --bundle-id project-1 --type workspace
```

想给示例接一个界面时，用下面的命令列出当前支持的状态、动作和阻断原因。字段定义见[适配器接口](../../dev/ADAPTER_SPEC.md)。

```sh
node docs/examples/generic-adapter/generic-adapter.mjs contract
```

## 5. 向桌面端申请权限

`request` 只输出 JSON。下面的申请只读资料包详情，有效期 15 分钟。重定向前先完成第 1 步，确保输出目录存在。

```sh
node docs/examples/generic-adapter/generic-adapter.mjs request auth --scope bundle.read --request-id preview-1 --ttl-seconds 900 --reason "Preview project files" > target/adapter-demo/auth.json
```

要实际申请时，启动**自己的测试客户端**，在 **AI 与应用 → 本机接入** 核对监听地址。将下面的 `PORT` 换成显示的端口。这条 curl 命令会发出授权申请。

```sh
curl --noproxy 127.0.0.1 --header "Content-Type: application/json" --data-binary @target/adapter-demo/auth.json http://127.0.0.1:PORT/bridge/request
```

在发起请求的终端查看 `authorization_code`。核对客户端显示的应用和权限后输入授权码。不要公开这段响应。测试完在 **AI 与应用** 撤销授权。

`post` 会直接向 `127.0.0.1:PORT/bridge/request` 发送请求并打印响应。例如，以下命令查询事件，不会等待新事件。请先在桌面端核对端口。

```sh
node docs/examples/generic-adapter/generic-adapter.mjs post events --port PORT --timeout-ms 0
```

### 检查本机接入

将 `PORT` 换成 **AI 与应用 → 本机接入** 显示的端口。重启后端口可能变化。

```sh
node docs/examples/generic-adapter/generic-adapter.mjs diagnose --port PORT
```

命令只向 `127.0.0.1:PORT` 发送一次 `transfer.status` 请求，不扫描端口、不跟随重定向、不申请权限，也不打印响应正文。读取成功可能更新授权的最后使用时间，权限和有效期不变。

只有 `authorized` 返回退出码 0，表示按响应判断，`generic.adapter.sample` 有 `transfer.status.read` 权限。上面的 `bundle.read` 是另一项权限。诊断无法验证服务端身份。以下情况返回退出码 1。

- `connection_refused` 表示连接被拒绝，请检查桌面端和端口。
- `timeout` 表示三秒内未收到完整响应。
- `unexpected_response` 表示响应不完整、格式有误、超过 64 KiB 或与请求不符。
- `needs_authorization` 表示需要检查该应用读取传输状态的权限。

## 6. 查看其他请求的正文

这些命令不会发出请求。`paired-example` 和 `project-1` 是占位值。真实发送需要在发送端申请 `bundle.send`，导入和撤回需要在接收端申请 `bundle.import.request`。读取传输状态需要 `transfer.status.read`。申请多个权限时可重复传入 `--scope`。

**发送端**

```sh
node docs/examples/generic-adapter/generic-adapter.mjs request send --bundle-root target/adapter-demo/exports/project-1 --type workspace --target-device-id paired-example --request-id send-1
node docs/examples/generic-adapter/generic-adapter.mjs request events --action-request-id send-1 --limit 20 --timeout-ms 15000
node docs/examples/generic-adapter/generic-adapter.mjs request results --action-request-id send-1
```

`bundle_root` 要用正斜杠分隔的相对路径。宿主按桌面进程自己的工作目录查找，和示例程序的工作目录可能不同。收到 `bundle_root_missing` 时先核对这一点。传绝对路径会被协议拒绝。

**接收端**

```sh
node docs/examples/generic-adapter/generic-adapter.mjs request detail --staged-bundle-id project-1
node docs/examples/generic-adapter/generic-adapter.mjs request import --staged-bundle-id project-1 --type workspace --conflict-strategy reject --request-id import-1
node docs/examples/generic-adapter/generic-adapter.mjs request rollback --bundle-id project-1 --request-id rollback-1
```

先查详情，再决定是否导入或撤回。每次新操作使用新的请求 ID。同一次操作超时后，先用原 ID 查结果。改动请求正文后不能使用原来的 ID。

## 7. 读取保存下来的响应

将你自己的响应另存为下表中的文件名。下列命令只读本机 JSON，不会查询服务。用完后妥善清理含有本机信息的文件。

| 文件 | 内容 | 主要输出 |
| --- | --- | --- |
| `send.json` | 刚提交动作时的响应 | 是否已入队、已有结果或请求 ID 冲突 |
| `events.json` | `events.poll` 响应 | 下一页游标及是否应查询结果 |
| `results.json` | `actions.results` 响应 | `missing`、`pending`、`running` 或 `result` |
| `detail.json` | `bundle.detail` 响应 | 导入条件、冲突和能否请求撤回 |

```sh
node docs/examples/generic-adapter/generic-adapter.mjs retry-state --response send.json --action-request-id send-1
node docs/examples/generic-adapter/generic-adapter.mjs cursor --response events.json
node docs/examples/generic-adapter/generic-adapter.mjs event-state --response events.json --action-request-id send-1
node docs/examples/generic-adapter/generic-adapter.mjs action-state --response results.json --action-request-id send-1
node docs/examples/generic-adapter/generic-adapter.mjs receipt-state --response detail.json --bundle-id project-1
```

`next_poll.mode` 为 `drain_page` 时继续读下一页，`reset_cursor` 时从无游标的快照重读，`wait` 时等待新事件。收到 `query_results` 或 `must_query_results: true` 后按动作 ID 查结果。`next_action` 是示例程序给界面的提示，真正的结果以宿主返回的 `lifecycle_status` 和 `reason` 为准。

常见问题可以按下表排查。

| 结果 | 先检查 |
| --- | --- |
| `bundle_invalid`、`bundle_type_mismatch` | 清单类型、实际文件和摘要是否一致 |
| `trusted_target_missing`、`bundle_send_failed` | 两台设备是否仍配对，接收端能否收件 |
| `bundle_import_conflict` | 询问用户是否改名导入或跳过冲突，保留旧文件 |
| `bundle_import_receipt_missing`、`bundle_rollback_blocked` | 目标目录、已导入的文件和最新凭据是否仍存在 |
| `bundle_import_failed`、`bundle_rollback_failed` | 先检查已有写入，保留失败原因，避免重复操作 |

## 运行测试

```sh
node --test apps/desktop/test/genericAdapterSample.test.mjs
cargo test -p nekolattice-desktop local_bridge
```

[资料包格式](../../dev/BUNDLE_SPEC.md) · [本机 API](../../dev/ADAPTER_SPEC.md) · [安全限制](../../dev/SECURITY.md#local-bridge)
