/* The host reviews its private interruption records. Directory scan samples
   are deliberately not an input to either cleanup command. */
import { useEffect, useRef, useState } from "react";
import { useAppContext } from "../context/AppContext";
import { errorMessage } from "../context/helpers";
import { isActiveTransfer } from "../shell/model";
import { useNav } from "../shell/nav";
import { invokeCommand } from "../tauri";
import { formatBytes } from "../transferProgress";
import { Group, Row, Seg } from "../ui/lattice";
import { ConfirmRow } from "./parts";

interface Review {
  scope: string;
  days: 0 | 7 | 30;
  items: { id: string; path: string; bytes: number }[];
}

type Pending = { kind: "clear"; review: Review } | { kind: "policy"; review: Review; days: 7 | 30 };

export function PartialCleanup({ invalidate }: { invalidate: () => void }) {
  const { t, receiveTransferStatus } = useAppContext();
  const { toast } = useNav();
  const receiving = isActiveTransfer(receiveTransferStatus);
  const [review, setReview] = useState<Review | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const lock = useRef(false);

  useEffect(() => {
    let live = true;
    setReview(null);
    setPending(null);
    if (receiving) return;
    setError("");
    void invokeCommand<Review>("review_partials").then(next => {
      if (live) setReview(next);
    }).catch(cause => {
      if (live) setError(errorMessage(cause));
    });
    return () => { live = false; };
  }, [revision, receiving]);

  const run = async (action: Pending | { kind: "policy"; review: Review; days: 0 }) => {
    if (lock.current || receiving || action.review !== review) return;
    lock.current = true;
    setWorking(true);
    setError("");
    const { scope, items } = action.review;
    try {
      if (action.kind === "clear") {
        const removed = await invokeCommand<number>("clear_partials", { scope, ids: items.map(item => item.id) });
        invalidate();
        toast(t("已清理 {removed} / {total}", { removed, total: items.length }), { icon: "info" });
      } else {
        await invokeCommand("set_partial_retention", { scope, days: action.days });
      }
      setPending(null);
      setRevision(n => n + 1);
    } catch (cause) {
      setError(errorMessage(cause));
      setPending(null);
      if (action.kind === "clear") invalidate();
    } finally {
      lock.current = false;
      setWorking(false);
    }
  };

  const items = review?.items ?? [];
  const size = formatBytes(items.reduce((sum, item) => sum + item.bytes, 0));
  const busy = working || !!pending || receiving;
  return (
    <Group title={t("续传临时文件")}>
      {error && <Row title={t(error)}>
        <button type="button" className="btn" disabled={busy} onClick={() => setRevision(n => n + 1)}>{t("重试")}</button>
      </Row>}
      {!review && !error && <Row title={t(receiving ? "收件或清理正在进行，请稍后再试" : "正在读取…")} />}
      {review && !error && <>
        <Row title={t("可清理")} sub={t("仅清理本机创建且未被修改的断点文件")}>
          <button type="button" className="btn" disabled={busy || !items.length}
            onClick={() => setPending({ kind: "clear", review })}>{t("清理")} · {size.replace(" ", "\u00a0")}</button>
        </Row>
        {!!items.length && (
          <div className="row stack">
            <details className="usage-samples" key={revision}>
              <summary>{t("{n} 个文件", { n: items.length })}</summary>
              {items.map(item => <div key={item.id} className="mono"><bdi>{item.path}</bdi><span>{formatBytes(item.bytes)}</span></div>)}
            </details>
          </div>
        )}
        {pending?.kind === "clear" && <ConfirmRow title={t("清理 {size} 的续传文件？", { size })}
          sub={t("清理后需要从头接收，不能撤销")} yes={t("清理")} busy={working || receiving}
          onNo={() => { if (!lock.current) setPending(null); }} onYes={() => void run(pending)} />}
        <Row title={t("自动清理续传临时文件")} sub={t("启动时检查当前收件目录")}>
          <Seg label={t("自动清理续传临时文件")} value={String(review.days)} disabled={busy}
            items={[["0", t("关")], ["7", t("7 天")], ["30", t("30 天")]]}
            onChange={next => {
              if (next === "0") void run({ kind: "policy", review, days: 0 });
              else setPending({ kind: "policy", review, days: next === "7" ? 7 : 30 });
            }} />
        </Row>
        {pending?.kind === "policy" && <ConfirmRow
          title={t("自动清理 {days} 天没续传的文件？", { days: pending.days })}
          sub={t("清理后需要从头接收，不能撤销")} yes={t("保存")} busy={working || receiving}
          onNo={() => { if (!lock.current) setPending(null); }} onYes={() => void run(pending)} />}
      </>}
    </Group>
  );
}
