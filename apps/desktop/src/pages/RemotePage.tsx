/* 远程工作区总览：侧栏里一直在的入口。每台配对设备一行，能打开的直接给「打开」，
   打不开的写清还差哪一步；停在这一页时 4 秒问一遍，对方一打开这里就跟着亮。最下面是这台电脑自己的共享。 */
import { useAppContext } from "../context/AppContext";
import { selfArt, useDeviceViews, type DeviceView, type Tr } from "../shell/model";
import { useNav } from "../shell/nav";
import { useHostShare } from "../shell/hostShare";
import { RequestAccess } from "./workspace/RequestAccess";
import { GrantTime } from "../ui/GrantTime";
import { levelLabel } from "../shell/workspaceAccess";
import { useDeviceShare } from "../shell/remoteShares";
import type { ShareState } from "../shell/shareProbe";
import { Art, Ic } from "../ui/icons";
import { Empty, cx, useJust } from "../ui/lattice";

export function RemotePage() {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const devices = useDeviceViews(ctx);

  if (devices.length === 0) {
    return (
      <div className="page narrow">
        <Empty
          icon="folderOpen"
          title={t("先配对一台电脑")}
          sub={t("配对后，向对方申请访问文件夹")}
          action={<button type="button" className="btn btn--primary" onClick={() => nav.go("pair")}>{t("配对新设备")}</button>}
        />
      </div>
    );
  }
  return (
    <div className="page narrow remote">
      <div className="card">
        <div className="card-h"><h2>{t("别的电脑")}</h2></div>
        {devices.map((device) => <DeviceRow key={device.id} device={device} />)}
      </div>
      <OwnCard />
    </div>
  );
}

/** 打不开时还差哪一步。连不上分不清是没打开还是被防火墙挡住，就两个都说 */
function gapText(share: ShareState, name: string, t: Tr): string {
  if (share.phase === "loading") return t("正在问 {name}…", { name });
  if (share.phase === "locked") return t(share.pending ? "等待对方确认" : "未授权");
  if (share.phase === "open") return share.level ? [share.label, t(levelLabel[share.level])].join(" · ") : share.label;
  if (share.gap === "folder") return t("还没选要共享的文件夹");
  if (share.gap === "off") return t("还没打开共享");
  if (share.gap === "unreachable") return t("还没打开共享，或者被防火墙挡住了");
  return t(share.reason);
}

/** 五格像素：亮着是能打开，来回闪是在等对方，只剩底格是不通 */
function Wire({ state, just }: { state: "is-open" | "is-wait" | "is-off"; just?: string }) {
  return <span className={cx("wire", state, just)} aria-hidden="true"><i /><i /><i /><i /><i /></span>;
}

function DeviceRow({ device }: { device: DeviceView }) {
  const nav = useNav();
  const { t } = useAppContext();
  const share = useDeviceShare(device.id, device.online);
  const open = device.online && share.phase === "open";
  const just = useJust(open);
  // 对方在线、只差它自己动手：告诉人去哪台电脑的哪里打开
  const theirs = device.online && share.phase === "none" && share.gap !== "other";

  return (
    <div className={cx("offer-row", "remote-row", !device.online && "is-off")}>
      <Art id={device.art} />
      <div>
        <strong>{device.name}</strong>
        <span>
          {open && <Ic name="folderOpen" size="xs" />}
          {device.online ? gapText(share, device.name, t) : t("暂未发现设备。请确认双方在同一局域网，并在对方电脑上打开收件")}
        </span>
        {open && <span><GrantTime lifetime={share.lifetime} end={share.end} /></span>}
        {theirs && <span className="remote-how">{t("对方电脑 › 设置 › 本机共享")}</span>}
      </div>
      <Wire state={!device.online ? "is-off" : open ? "is-open" : "is-wait"} just={just} />
      {share.phase === "locked" && <RequestAccess device={device} share={share} />}
      {open && <button type="button" className="btn btn--primary" onClick={() => nav.go(`ws:${device.id}`)}>{t("打开文件夹")}</button>}
    </div>
  );
}

/** 反过来：别的电脑能不能打开这台的文件夹。只读，改在设置里 */
function OwnCard() {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const { host, shared, failed, unavailable } = useHostShare();

  return (
    <div className="card">
      <div className="card-h"><h2>{t("这台电脑")}</h2></div>
      <div className="offer-row remote-row">
        <Art id={selfArt(ctx.snapshot?.device_identity.platform)} />
        <div>
          <strong>{ctx.snapshot?.device_name || t("这台电脑")}</strong>
          <span>
            {failed ? t("无法读取共享状态") : unavailable ? t("共享没有启动") : shared
              ? t("已授权 {n} 台设备", { n: host?.grants.length ?? 0 })
              : host?.enabled ? t("还没选要共享的文件夹") : t("还没打开共享")}
          </span>
        </div>
        <Wire state={shared && host?.grants.length ? "is-open" : "is-off"} />
        <button type="button" className="btn" onClick={() => nav.openPrefs("workspace")}>{t("设置本机共享")}</button>
      </div>
    </div>
  );
}
