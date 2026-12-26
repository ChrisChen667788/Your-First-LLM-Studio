"use client";
import { useState } from "react";

export function UpgradePaste({
  isEnglish = false,
  apply,
  editing,
}: {
  isEnglish?: boolean;
  apply: (raw: string, mode: "single" | "lines", singleSource?: string) => Promise<boolean>;
  editing: (active: boolean) => void;
}) {
  const t = (zh: string, en: string) => isEnglish ? en : zh;
  const [text, setText] = useState("");
  const [source, setSource] = useState("");
  const [multi, setMulti] = useState(false);
  const [reading, setReading] = useState(false);
  return (
    <details className="rounded-xl border border-cyan-300/25 p-4 text-sm">
      <summary className="cursor-pointer text-cyan-200">{t("粘贴自己的任务 · 一题或批量导入", "Paste one task or a list")}</summary>
      <p className="my-3 text-slate-300">
        {t("只在本页解析。请先去掉真实姓名、联系方式和凭据，自动检查可能漏检。导入后默认按已见材料处理。", "Parsed on this page. Remove names, contact details and credentials first. Automatic checks can miss them. Imported tasks count as previously seen by default.")}
      </p>
      <label>
        <input
          type="checkbox"
          checked={multi}
          disabled={reading}
          onChange={(e) => setMulti(e.target.checked)}
        />{" "}
        {t("每行一题，支持从表格复制", "One task per line, including pasted spreadsheet rows")}
      </label>
      {multi && (
        <p className="my-2">
          {t("按 Tab 分列，依次为题目、场景、来源组、必过（是/否或 yes/no）。后三列可省略。同份材料填同一组，空组不计独立来源。",
            "Separate the prompt, scenario, source group and required flag (yes/no) with tabs. Only the prompt is required. Group tasks from one source together. Blank groups do not count as independent sources.")}
        </p>
      )}
      {!multi && <label className="mt-2 block">{t("来源组（可选）", "Source group (optional)")}
        <input className="ml-2 max-w-full rounded bg-slate-950 px-2 py-1" value={source} maxLength={120}
          disabled={reading} onChange={e => setSource(e.target.value)} placeholder={t("例如 会议01", "e.g. Meeting01")} />
        <span className="mt-1 block text-xs text-slate-300">{t("同一材料用同一组。留空不计入独立来源或双次复用验证。", "Use the same group for the same material. Ungrouped tasks do not count as independent sources or verified reuse.")}</span>
      </label>}
      <textarea
        aria-label={t("粘贴任务", "Paste tasks")}
        dir="auto"
        rows={5}
        disabled={reading}
        className="my-3 block w-full rounded-lg bg-slate-950 p-3"
        placeholder={
          multi
            ? t("请提取会议决定\t会议整理\t会议01\t是", "List decisions\tMeetings\tMeeting01\tyes")
            : t("可粘贴带换行的一道题，例如一段代码或一份会议记录。", "Paste a task in any language. You can include line breaks, code or meeting notes.")
        }
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          editing(!!e.target.value.trim());
        }}
      />
      <button
        type="button"
        className="rounded-lg bg-cyan-200 px-4 py-2 text-slate-950 disabled:opacity-50"
        disabled={!text.trim() || reading}
        onClick={async () => {
          setReading(true);
          try {
            if (await apply(text, multi ? "lines" : "single", source)) {
              setText(""); setSource("");
              editing(false);
            }
          } finally {
            setReading(false);
          }
        }}
      >
        {t("检查并使用这些题", "Check and use tasks")}
      </button>
      {text && (
        <button
          type="button"
          disabled={reading}
          className="ml-4 text-cyan-200"
          onClick={() => {
            setText(""); setSource("");
            editing(false);
          }}
        >
          {t("放弃粘贴", "Discard pasted text")}
        </button>
      )}
    </details>
  );
}
