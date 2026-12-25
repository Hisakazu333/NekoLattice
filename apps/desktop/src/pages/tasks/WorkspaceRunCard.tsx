import { useState } from "react";
import { useAppContext } from "../../context/AppContext";
import { controlCopy } from "../../context/workspaceTasks";
import { fmt } from "../../shell/model";
import { useNav } from "../../shell/nav";
import { clockLeft } from "../../shell/timeLeft";
import { Ic, Thumb } from "../../ui/icons";
import { cx } from "../../ui/lattice";
import { useDeadline } from "../../ui/useDeadline";
import { copyControls, copyPercent, copyPhase, type CopyControl, type CopyTask } from "../workspace/copy";
import { errText } from "../workspace/utils";

export function WorkspaceRunCard({ task }: { task: CopyTask }) {
  const { t } = useAppContext();
  const { toast } = useNav();
  const [busy, setBusy] = useState(false);
  const { now } = useDeadline(task.wait_until_ms);
  const pct = copyPercent(task);
  const done = task.state === "completed";
  const label = t(copyPhase(task));
  const controls = copyControls(task);
  const wait = task.state === "paused" || task.state === "reconnecting";
  const actions = {
    resume: task.state === "paused" ? "继续" : "立即重试",
    cancel: "取消", pause: "暂停", dismiss: "移除"
  };
  const apply = async (action: CopyControl) => {
    if (busy) return;
    setBusy(true);
    try {
      await controlCopy(task.id, action);
    } catch (error) {
      toast(t(errText(error)), { tone: "error", icon: "alert" });
    } finally {
      setBusy(false);
    }
  };
  const file = task.name || t("文件");
  // The bar covers transfer and verification. Show the file size once, with
  // the current pass's byte count on hover instead of two competing ratios.
  const detail = task.phase === "transfer" || task.phase === "verify"
    ? fmt(task.bytes) + " / " + fmt(task.total) : undefined;
  return (
    <article className="card task-copy" aria-label={file}>
      <div className="card-h">
        <h2><Ic name={task.upload ? "up" : "down"} />{t("工作区")} · {t(task.upload ? "上传" : "下载")}</h2>
        <div className="confirm-actions">
          {controls.map(action => (
            <button key={action} type="button" className={cx("btn", action !== "resume" && "btn--plain")}
              disabled={busy} onClick={() => void apply(action)}>{t(actions[action])}</button>
          ))}
        </div>
      </div>
      <div className="xfer">
        <Thumb name={file} />
        <div style={{ minWidth: 0 }}>
          <div className="xfer-name">
            <strong dir="auto" title={file}>{file}</strong>
            <span><bdi>{task.device_name}</bdi> / <bdi>{task.root_label}</bdi></span>
          </div>
          {pct !== null && <div className={cx("bar", done && "is-done", !done && task.state !== "running" && "is-still")}
            role="progressbar" aria-label={file} aria-valuenow={pct} title={detail}>
            <i style={{ width: pct + "%" }} />
          </div>}
          <div className="nums">
            <span role="status" className={cx(done && "ok-text", task.state === "failed" && "state-bad")}>
              {done && <Ic name="checkCircle" size="xs" />}{label}
            </span>
            {pct !== null && !done && <b>{pct}%</b>}
            {task.phase !== "pick" && <span title={detail}>{fmt(task.total)}</span>}
            {wait && task.wait_until_ms != null &&
              <span>{t("断点保留 {time}", { time: clockLeft(task.wait_until_ms, now) })}</span>}
          </div>
          {task.error && <p className="task-error">{t(task.error)}</p>}
        </div>
      </div>
    </article>
  );
}
