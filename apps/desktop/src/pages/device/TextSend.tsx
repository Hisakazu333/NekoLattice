import { useRef, useState } from "react";
import { useAppContext } from "../../context/AppContext";
import { errorMessage } from "../../context/helpers";
import { keyLabel } from "../../shell/Sidebar";
import type { DeviceView } from "../../shell/model";
import { invokeCommand } from "../../tauri";
import { SendDialog } from "../../ui/SendDialog";

export function TextSend({ device, close }: { device: DeviceView; close: () => void }) {
  const ctx = useAppContext();
  const { t } = ctx;
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);
  const tooLong = new TextEncoder().encode(text).byteLength > 2 * 1024 * 1024;
  const valid = !!device.nearby && !!text.trim() && !tooLong;
  const submit = async () => {
    if (!valid || !device.nearby || sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    ctx.setError(null);
    try {
      const path = await invokeCommand<string>("stage_text_snippet", { text });
      const outcome = await ctx.sendDroppedPathsTo(device.nearby, [path]);
      if (outcome === "queued" || outcome === "succeeded") close();
    } catch (error) {
      ctx.setError(errorMessage(error));
    } finally {
      setSending(false);
      sendingRef.current = false;
    }
  };
  return (
    <SendDialog title={t("发给 {name}", { name: device.name })} close={() => { ctx.setError(null); close(); }} locked={sending}>
      <textarea data-initial className="snippet-input" aria-label={t("输入或粘贴文字")} placeholder={t("输入或粘贴文字")}
        value={text} disabled={sending} onChange={e => setText(e.target.value)}
        onKeyDown={e => {
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void submit();
          }
        }} />
      {tooLong && <p className="state-bad" role="alert">{t("文本超过 2 MB 上限，请改用文件发送")}</p>}
      {!device.nearby && <p className="state-bad" role="alert">{t("这台设备不在线，等它上线再发")}</p>}
      {ctx.error && <p className="state-bad" role="alert">{t(ctx.error)}</p>}
      <div className="confirm-actions">
        {sending ? <>
          <span className="picked-info">{t("正在传")}</span>
          <button type="button" className="btn" disabled={ctx.busy !== "send" || ctx.sendTargetId !== device.id}
            onClick={() => void ctx.cancelCurrentTransfer("send")}>{t("取消")}</button>
        </> : <>
          <button type="button" className="btn btn--plain" onClick={close}>{t("取消")}</button>
          <button type="button" className="btn btn--primary" disabled={!valid} onClick={() => void submit()}>
            {t("发送")} <kbd>{keyLabel("Enter")}</kbd>
          </button>
        </>}
      </div>
    </SendDialog>
  );
}
