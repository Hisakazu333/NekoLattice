import { useEffect, useId, useState } from "react";
import { useAppContext } from "../context/AppContext";
import { copyTextToClipboard } from "../context/helpers";
import { useNav } from "../shell/nav";
import { fingerprintDisplay } from "./fingerprintFormat";
import { Ic } from "./icons";

/** The same four-by-four groups on the two devices, including narrow dialogs.
 * Keep copy feedback inside the modal, where app-level toasts are obscured. */
export function Fingerprint({ value, success, compact, collapsible }: {
  value: string;
  success?: string;
  compact?: boolean;
  collapsible?: boolean;
}) {
  const { t } = useAppContext();
  const { toast } = useNav();
  const [expandedValue, setExpandedValue] = useState("");
  const groupId = useId();
  const [notice, setNotice] = useState<{ value: string; ok: boolean } | null>(null);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 2300);
    return () => window.clearTimeout(timer);
  }, [notice]);
  if (!value) return null;
  const { algorithm, blocks, summary } = fingerprintDisplay(value);
  const fold = !!collapsible && !!algorithm;
  const expanded = !fold || expandedValue === value;
  const copy = async () => {
    try {
      await copyTextToClipboard(value);
      setNotice({ value, ok: true });
      if (success) toast(success, { icon: "copy" });
    } catch {
      setNotice({ value, ok: false });
    }
  };
  const feedback = notice?.value === value ? notice : null;
  return (
    <span className="fingerprint">
      <span className="fp-heading">
        {compact && <Ic name="lock" size="xs" />}
        {fold ? (
          <button type="button" className="fp-reveal" aria-controls={groupId} aria-expanded={expanded}
            onClick={() => setExpandedValue(expanded ? "" : value)}>
            {t("设备指纹")}
            {expanded ? algorithm : <bdi className="mono">{summary}</bdi>}
            <Ic name="chev" size="xs" />
          </button>
        ) : <>{t(compact ? "指纹" : "设备指纹")}{algorithm && " · " + algorithm}</>}
        <button type="button" className="fp-copy" title={t("复制设备指纹")} aria-label={t("复制设备指纹")}
          onClick={() => void copy()}>
          <Ic name={feedback?.ok ? "check" : "copy"} size="sm" />
        </button>
        <span role="status">{feedback && !(feedback.ok && success) && t(feedback.ok ? "已复制设备指纹" : "复制失败")}</span>
      </span>
      <span className="fp-groups mono" dir="ltr" hidden={!expanded} id={groupId}>
        {blocks.map((block, index) => <bdi key={index}>{block}</bdi>)}
      </span>
    </span>
  );
}
