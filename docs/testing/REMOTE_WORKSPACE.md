# 远程工作区测试

[English](REMOTE_WORKSPACE.en.md) · [使用说明](../dev/REMOTE_WORKSPACE.md) · [默认权限 #296](https://github.com/Hisakazu333/NekoLattice/issues/296) · [分设备授权 #297](https://github.com/Hisakazu333/NekoLattice/issues/297)

## 在本地运行

从仓库根目录运行。以下测试无需容器。

```sh
cargo test --locked -p nekolattice-desktop -- remote_access workspace_copy bridge_workspace_changes path_dialog
cargo test --locked -p nekolattice-service --features remote-workspace workspace::policy_tests
cargo test --locked -p nekolattice-service --features remote-workspace workspace::copy
cargo test --locked -p nekolattice-storage --lib -- workspace::tests::download_ workspace::tests::upload_
node --test "apps/desktop/test/workspace*.test.*" "apps/desktop/test/remoteOverview.test.mjs"
```

[上传回环测试](../../apps/desktop/src-tauri/src/commands/tests/workspace_copy.rs)通过 TCP 传文件，并在共享端通过本机 HTTP 请求授权、取回通知。断线重试时，分块和临时文件都不应出现在通知里。恢复后只收到一条最终文件的 `upload`，下载副本与原件的 SHA-256 相同。

下面的命令会额外运行两个需要 Docker 的测试。先按[隔离终端说明](../dev/REMOTE_WORKSPACE.md#使用隔离终端)准备指定镜像。使用专用测试环境，不更改正在使用的容器。

```sh
cargo test --locked -p nekolattice-service --features remote-workspace workspace::sandbox -- --include-ignored --test-threads=1
```

## 两台实体机

使用可重置的测试配置和临时文件夹。A 共享目录，B 申请访问。记录两端系统、版本、网络、接收目录和测试文件 SHA-256。最后对调角色再测一次。

| 操作 | 预期 |
| --- | --- |
| 两端各运行 `npm run tauri dev`，分别试新配置和旧版已开启共享的配置 | 默认不监听 45822。 |
| 配对，只在 A 开启申请，不选目录 | B 看不到目录名，文件操作被拒绝。A 关闭共享后监听停止。 |
| A 选定目录，B 申请。分别拒绝、取消、等待超时 | 没有授权。拒绝后 30 秒内不能再申请。校对申请中的设备指纹。 |
| A 仅开放一个只读子目录 | B 能下载，不能看同级目录、写入、删除或直接运行终端。 |
| 改为 1 小时读写。B 重新打开并编辑，A 先保存另一份修改 | B 看到冲突。另存副本后 A 的原件不变。 |
| 上传和下载分别中途断开测试网络，恢复后继续 | 「进行中」保留任务。比较源、目标和回传副本的 SHA-256，历史中每笔任务只有一条。 |
| 暂停、切页、继续、取消、等待 10 分钟，分别重试 | 切页不取消。取消和超时后停止，不覆盖同名文件。 |
| 上传中改动源文件或撤权 | 停止传输。A 的访问记录能查到对应结果，B 不能用旧授权继续写。 |
| A 的本机应用[申请通知](../dev/ADAPTER_SPEC.md#监听远程修改)。B 改名。A 在下一次轮询等待中撤销应用授权，B 再保存 | 第一次只收到一个 `rename` 事件，`previous_path` 和 `path` 分别是改名前后的相对路径。撤权后不再返回工作区事件。B 仍按自己的目录授权操作。 |
| 单独开启终端申请，分别拒绝、同意一次、调整窗口、按 Ctrl+C、断开 | 只在批准后启动。再次连接需重新申请。另用无引擎或无指定镜像的环境验证拒绝启动。 |
| 更换目录、解除配对、重启、关闭共享 | 核对旧授权和终端状态。本次运行授权随退出失效，长期授权单独检查。关闭共享后端口释放。 |

## 同一台 Mac 上的双端记录

2026-12-25 在一台 Mac 上启动两个 Tauri 进程，各用独立的身份、配对记录和数据目录。连接走 TCP 回环，测试用文件选择器提供临时路径。通过界面批准 1 小时读写权限。

| 操作 | 观察结果 |
| --- | --- |
| 第二个上传块已写入但回执未到时断线，暂停、切页、继续 | 13 个块各写入一次 |
| 下载第一块后，在第二块返回前断线 | 从第 262144 字节继续 |
| 比较源文件、上传结果和下载结果 | 三份文件均为 3145744 字节，SHA-256 相同 |
| 另一次下载中途取消，再撤销权限 | 临时目录没有残留。历史有记录，旧授权被拒绝。 |

校验值为 `295b0e52f26760e15dab5e53f702aaeefc5dc234a5344145ee7278df05e3ffc1`。

### 2026-12-26 双向复测

在同一台 Mac 上用 `npm run tauri dev` 启动两份 0.2.0 客户端，A 用新配置，B 用旧版已开启共享和终端、已选过目录的配置。测试程序提供设备发现结果和临时目录，用独立端口走 TCP 回环。两端完成配对后互换共享方和访问方。

| 操作 | 观察结果 |
| --- | --- |
| 启动后查看共享和终端，再允许申请 | 两端默认都没有监听工作区端口。B 仍记得目录，但对端没有访问权。 |
| 先授权只读，再改成读写 | 只读时不能写文件或读目录外的文件。改为读写后旧授权失效，删除仍被拒绝。 |
| 共享方先在本机改文件，对端用旧版本保存 | 保存失败，本机修改保留。重新读取后可以保存。 |
| 在「AI 与应用」批准通知，再从对端保存文件、新建目录、改名 | 本机应用通过 HTTP 轮询收到 `save`、`create_directory` 和 `rename` 各一次。冲突和本机修改没有产生通知。 |
| 在轮询等待中撤销应用权限，再撤销设备权限 | 轮询返回 `pending_auth`，对端仍能保存。撤销设备权限后，用原授权读写都失败。 |

### 隔离终端

同一组客户端也分别做过共享方。共享方通过「本机共享」开启终端申请，在界面上批准一次，随后用顶部的「断开」结束会话。访问方用 Tauri 命令发送输入和窗口尺寸。

- 只有文件夹授权时无法启动终端。单独批准后，容器内工作目录为 `/workspace`，用户 ID 为 65534。调整到 111 列、31 行后，`stty size` 返回 `31 111`。Ctrl+C 能中断正在运行的命令。
- 断开后访问方收到会话结束通知，原会话不再接受输入。两次立即重试都失败，等满 5 秒后可重新申请。
- 共享方拒绝第二次申请。按共享方的访问记录，一次重试发生在拒绝后 29.2 秒，仍被拒绝。32.7 秒时新申请成功，访问方取消后不能再凭该申请打开终端。

以上同机测试都未覆盖实体双机、跨设备发现、真实网卡与防火墙、系统选择窗口或 Windows 实机。
