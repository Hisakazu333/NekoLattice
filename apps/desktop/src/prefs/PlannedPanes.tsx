/* 设置 · 算力与工具、通知、高级：照原型 PANE_BODY.caps / notify / advanced。
   宿主还没有算力调度、系统通知和日志导出，这三页只列将来会有的项，全部标「规划中」，
   不放示例数值；「谁能用」列的是真实的可信设备。 */
import { useAppContext } from "../context/AppContext";
import { useDeviceViews } from "../shell/model";
import { Art } from "../ui/icons";
import { Group, PlannedTag, Row, Switch } from "../ui/lattice";

const noop = () => undefined;

export function CapsPane() {
  const ctx = useAppContext();
  const { t } = ctx;
  const devices = useDeviceViews(ctx);
  return (
    <>
      <Group title={t("开放这台电脑")} side={<PlannedTag />}>
        <Row title={t("开放算力")}><Switch on={false} label={t("开放算力")} disabled onChange={noop} /></Row>
        <Row title={t("开放应用工具")}><Switch on={false} label={t("开放应用工具")} disabled onChange={noop} /></Row>
      </Group>
      <Group title={t("谁能用")} side={<PlannedTag />}>
        {devices.length
          ? devices.map((device) => (
            <div className="row" key={device.id}>
              <div className="row-lead"><Art id={device.art} /><div className="row-main"><strong>{device.name}</strong></div></div>
              <Switch on={false} label={t("允许 {name} 使用", { name: device.name })} disabled onChange={noop} />
            </div>
          ))
          : <Row title={t("还没有可信设备")} />}
      </Group>
      <Group title={t("限制")} side={<PlannedTag />}>
        <Row title={t("显存上限")} />
        <Row title={t("单个任务最长")} />
        <Row title={t("只在接通电源时")} />
        <Row title={t("我在用电脑时暂停")} />
      </Group>
    </>
  );
}

export function NotifyPane() {
  const { t } = useAppContext();
  return (
    <>
      <Group title={t("什么时候通知你")} side={<PlannedTag />}>
        <Row title={t("来件和授权申请")} />
        <Row title={t("传输完成")} />
        <Row title={t("传输失败或被拒绝")} />
        <Row title={t("有设备打开了你的共享文件夹")} />
      </Group>
      <Group title={t("怎么通知")} side={<PlannedTag />}>
        <Row title={t("通知里显示文件名")} />
        <Row title={t("只在 NekoLattice 不在前台时通知")} />
        <Row title={t("提示音")} />
      </Group>
    </>
  );
}

export function AdvancedPane() {
  const { t } = useAppContext();
  return (
    <>
      <Group title={t("日志")}>
        <Row title={t("日志详细程度")}><PlannedTag /></Row>
        <Row title={t("日志文件夹")}><PlannedTag /></Row>
      </Group>
      <Group title={t("诊断信息")}>
        <Row title={t("导出诊断信息")} sub={t("不含文件内容和收件码")}><PlannedTag /></Row>
      </Group>
      <Group title={t("重置")}>
        <Row title={t("恢复默认设置")} sub={t("不影响配对和收到的文件")}><PlannedTag /></Row>
      </Group>
    </>
  );
}
