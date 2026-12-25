# 远程工作区测试

[使用说明](../dev/REMOTE_WORKSPACE.md) · [默认权限 #296](https://github.com/Hisakazu333/NekoLattice/issues/296) · [分设备授权 #297](https://github.com/Hisakazu333/NekoLattice/issues/297)

## 在本地运行

从仓库根目录运行。以下测试无需容器。

```sh
cargo test --locked -p nekolattice-desktop -- remote_access workspace_copy bridge_workspace_changes path_dialog
cargo test --locked -p nekolattice-service --features remote-workspace workspace::policy_tests
cargo test --locked -p nekolattice-service --features remote-workspace workspace::copy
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
| A 的本机应用[申请通知](../dev/ADAPTER_SPEC.md#监听远程修改)。B 改名。A 在下一次轮询等待中撤销应用授权，B 再保存 | 第一次收到两条相对路径，分别代表改名前后。撤权后不再返回工作区事件。B 仍按自己的目录授权操作。 |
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

这次运行没有覆盖实体双机、跨设备发现、真实网卡与防火墙、系统选择窗口或 Windows 实机。
