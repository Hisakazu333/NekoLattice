import { useAppContext } from "../../context/AppContext";

/** The input owns the preview. Staging the UTF-8 file only happens on explicit submit. */
export function TextSend({ text, tooLong, onChange, onSubmit }: {
  text: string; tooLong: boolean; onChange: (next: string) => void; onSubmit: () => void;
}) {
  const { t } = useAppContext();
  return (
    <>
      <textarea data-initial className="snippet-input" aria-label={t("输入或粘贴文字")} placeholder={t("输入或粘贴文字")}
        value={text} aria-invalid={tooLong}
        onChange={event => onChange(event.target.value)}
        onKeyDown={event => {
          if ((event.metaKey || event.ctrlKey) && event.key === "Enter" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            if (!event.repeat && !tooLong) onSubmit();
          }
        }} />
      {tooLong && <p className="state-bad" role="alert">{t("文本超过 2 MB 上限，请改用文件发送")}</p>}
    </>
  );
}
