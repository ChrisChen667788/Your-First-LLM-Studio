"use client";
import { useState, useLayoutEffect, useRef } from "react";
import { locateWords } from "./locate-copy";
import { deferredPanel } from "./continuation-panel";
import { blankFields, emptySheet, type Entry, type Mark } from "./finding-types";
import { example, examplePolicy } from "./finding-example";
import css from "./LocateDesk.module.css";

const { Panel: Files } = deferredPanel(() => import("./ExcerptDesk"));
const { Panel: Desk } = deferredPanel(() => import("./LocateDesk"));
const { Panel: Journal } = deferredPanel(() => import("./ReturnCheckDesk"));
export default function LocateStart({ locale }: { locale: string }) {
  const c = locateWords(locale),
    { t } = c.f;
  const [view, show] = useState<"journal" | "personal" | "sample" | "files">();
  const [ref, set] = useState(""),
    [key, type] = useState(""),
    [raw, write] = useState("");
  const [permitted, allow] = useState(false);
  const start = useRef<HTMLButtonElement>(null);
  const back = t("返回复测入口", "Back to retests", "返回複測入口", "재검사로 돌아가기", "再テストに戻る");
  useLayoutEffect(() => {
    if (!view) start.current?.focus();
  }, [view]);
  if (view === "files") return <Files locale={locale} close={() => show(undefined)} />;
  if (view === "journal")
    return (
      <div className={css.stack}>
        <button type="button" className="cc-link" data-lc-menu="" onClick={() => show(undefined)}>
          {back}
        </button>
        <Journal locale={locale} sample={false} />
      </div>
    );
  if (view) {
    const sample = view === "sample";
    const item: Mark = {
      ...blankFields,
      key: key.trim(),
      id: "selected",
      start: 0,
      end: raw.length,
      region: "visible",
      layer: "model",
      use: "unknown",
      polarity: "unknown",
    };
    const from: Entry = sample
      ? example("B", "M5", "b")
      : {
          work: JSON.stringify(["manual", ref.trim()]),
          model: "",
          raw,
          side: "a",
          branch: "M5",
          revision: 1,
          round: "first",
          sheet: {
            ...emptySheet(),
            regions: [{ id: "visible", start: 0, end: raw.length, kind: "body" }],
            marks: [item],
          },
          sources: [],
          sameInput: false,
        };
    return (
      <Desk
        locale={locale}
        from={from}
        mark={sample ? from.sheet.marks.find((m) => m.id === "row")! : item}
        policy={
          sample
            ? examplePolicy()
            : {
                rule: "ask",
                required: key.trim() ? [key.trim()] : [],
                forbid: true,
                question: "",
                synonyms: [],
                delivery: "body",
              }
        }
        context={async () => from.work}
        sample={sample}
        versions={[]}
        close={() => {
          write("");
          set("");
          type("");
          allow(false);
          show(undefined);
        }}
      />
    );
  }
  return (
    <div className={css.root} data-lc-start="">
      <div className={css.highlight}>
        <strong>
          {t(
            "复查同一处错误",
            "Revisit the same mistake",
            "複查同一處錯誤",
            "같은 오류 다시 검토",
            "同じ誤りを再確認",
          )}
        </strong>
        <small>
          {t(
            "用已核实的首答片段开始。不会读取聊天历史，关闭后清除未保存的内容。",
            "Start with a verified excerpt of the first answer. Chat history stays separate. Closing clears unsaved work.",
            "用已核實的首答片段開始。不讀取聊天記錄，關閉後清除未儲存內容。",
            "확인한 첫 답변 일부로 시작합니다. 채팅 기록은 읽지 않으며 닫으면 미저장 내용이 삭제됩니다.",
            "確認済みの初回回答から開始します。履歴は読み取らず、閉じると未保存の内容は消えます。",
          )}
        </small>
        <div className={css.line}>
          <button
            type="button"
            ref={start}
            className="cc-primary"
            data-ex-open=""
            onClick={() => show("files")}
          >
            {c.openAnswers}
          </button>
          <button type="button" className="cc-button" data-lc-practice="" onClick={() => show("sample")}>
            {c.f.demo}
          </button>
          <button type="button" className="cc-link" data-lc-journal="" onClick={() => show("journal")}>
            {c.returning}
          </button>
        </div>
      </div>
      <div className={css.columns}>
        <label>
          {t(
            "工作代号（本机去重）",
            "Local work alias for deduplication",
            "工作代號（本機去重）",
            "작업 별칭(중복 확인)",
            "作業の別名（重複確認用）",
          )}
          <input
            autoComplete="off"
            maxLength={120}
            value={ref}
            data-lc-alias=""
            onChange={(e) => set(e.target.value)}
          />
        </label>
        <label>
          {c.key}
          <input
            autoComplete="off"
            maxLength={120}
            value={key}
            data-lc-key=""
            onChange={(e) => type(e.target.value)}
          />
        </label>
      </div>
      <label>
        {t(
          "已核实的旧错行",
          "Verified earlier passage",
          "已核實的舊錯列",
          "확인한 기존 오류 문구",
          "確認済みの誤り箇所",
        )}
        <textarea
          data-lc-old=""
          dir="auto"
          autoComplete="off"
          spellCheck={false}
          rows={3}
          maxLength={4000}
          value={raw}
          onChange={(e) => {
            write(e.target.value);
            allow(false);
          }}
        />
      </label>
      <label>
        <input
          type="checkbox"
          data-lc-permit=""
          checked={permitted}
          onChange={(e) => allow(e.target.checked)}
        />{" "}
        {c.allow}
      </label>
      <button
        type="button"
        data-lc-personal=""
        className="cc-primary"
        disabled={!permitted || !ref.trim() || !raw.trim()}
        onClick={() => show("personal")}
      >
        {c.title}
      </button>
    </div>
  );
}
