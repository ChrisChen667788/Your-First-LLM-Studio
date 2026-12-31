import { useRef, useState, useEffect } from "react";
import { readLocal } from "@/features/benchmark/reconcile-read";
import { accounts } from "./workload-accounts";
import { type Book, eraseRange } from "./workload-book";
import { blankJob, merge, privacySummary, visibleRows } from "./workload-records";
import { invalidate } from "./workload-trial";
import type { Words } from "./workload-copy";
import type { Category } from "./workload-types";
import css from "./Continuation.module.css";
import ui from "./Crossover.module.css";
type Props = {
  c: Words;
  book: Book;
  sample: boolean;
  categories: Category[];
  persisted?: Book;
  paused: boolean;
  onPause: () => void;
  onImport: (book: Book) => void;
  onWrite: (book: Book, deleteRange: boolean, disk?: Book) => void;
};
export function WorkloadPrivacy({
  c,
  book,
  sample,
  categories,
  persisted,
  paused,
  onPause,
  onImport,
  onWrite,
}: Props) {
  const t = c.t;
  const [first, from] = useState(1),
    [last, to] = useState(7);
  const [period, pick] = useState<"base" | "trial" | "both">("both");
  const [preview, show] = useState(false);
  const [pending, propose] = useState<ReturnType<typeof merge>>();
  const [error, warn] = useState(false),
    [busy, wait] = useState(false);
  const active = useRef<AbortController>();
  useEffect(() => () => active.current?.abort(), []);
  const [share, see] = useState(false);
  const plan = first <= last ? eraseRange(book, first, last, period) : undefined;
  const disk = first <= last && persisted ? eraseRange(persisted, first, last, period) : undefined;
  const jobs = visibleRows(book.history).filter((x) => !x.trial);
  const r = accounts(jobs, categories);
  const data = JSON.stringify(
    privacySummary(jobs, sample, r.net === undefined || jobs.some((x) => x.risk !== false || x.late !== false)),
    null,
    2,
  );
  function download() {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([data], { type: "application/json" }));
    a.download = "work-bands.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  async function load(file: File) {
    active.current?.abort();
    const op = new AbortController();
    active.current = op;
    wait(true);
    warn(false);
    propose(undefined);
    show(false);
    try {
      if (file.size > 1048576) throw Error("size");
      const text = await readLocal(file, op.signal);
      if (!op.signal.aborted) propose(merge(text, book.binding, sample, book.history, categories));
    } catch {
      if (!op.signal.aborted) warn(true);
    } finally {
      if (!op.signal.aborted) wait(false);
    }
  }
  const days = Array.from({ length: 7 }, (_, i) => <option key={i}>{i + 1}</option>);
  const job = blankJob("example-1", categories[0].id);
  return (
    <section className={css.study} data-use-privacy="">
      <h3>{c.pages[3]}</h3>
      <p>
        {t(
          "默认只保留在当前页。保存会在本机写入所选分工的事件代号、用时与修订历史。修改后需再次保存。",
          "Page only by default. Saving keeps event IDs, times and revisions locally for this assignment. Save again after changes.",
          "預設僅留本頁。儲存會寫入本機事件代號、時間與修訂歷程。修改後請再存。",
          "기본은 현재 화면에만 보관합니다. 저장 시 사건 ID와 시간, 변경 이력을 기기에 기록합니다. 변경 후 다시 저장하세요.",
          "初期状態ではこの画面のみ。保存すると端末にイベント ID、時間、変更履歴を記録します。変更後は再保存してください。",
        )}
      </p>
      <div className={ui.actions}>
        <button type="button" data-use-pause="" className="cc-button" aria-pressed={paused} onClick={onPause}>
          {paused
            ? t("恢复记录", "Resume", "恢復記錄", "계속 기록", "記録再開")
            : t("暂停记录", "Pause", "暫停記錄", "기록 중지", "記録を停止")}
        </button>
        {!sample && (
          <button
            type="button"
            disabled={paused || busy}
            className="cc-primary"
            data-use-store=""
            onClick={() => onWrite(book, false)}
          >
            {t("保存到本机", "Save on device", "儲存到本機", "기기에 저장", "端末に保存")}
          </button>
        )}
      </div>
      <details className={css.box} data-use-load="">
        <summary>
          {t("合并已有记录", "Merge existing entries", "合併已有紀錄", "기존 기록 병합", "既存記録を統合")}
        </summary>
        <small>
          {t(
            "仅接收本分工同一周的事件文件。每件用独立代号。重放只保留事件，原耗时不计。",
            "Select event files for this assignment and week. Use distinct job IDs. Replayed durations are dropped.",
            "限本分工同一週事件檔。每件代號獨立，忽略重播原耗時。",
            "같은 주와 분담의 파일만 사용합니다. 각 작업 ID는 달라야 합니다. 재생 시간은 제외됩니다.",
            "同じ週と分担の記録のみ。一件ずつ別の ID を使用。再生元の時間は除外します。",
          )}
        </small>
        <label data-triage-picker="">
          {t("打开本机文件", "Open file", "開啟本機檔案", "파일 열기", "ファイルを開く")}
          <input
            type="file"
            data-use-import=""
            disabled={busy || paused}
            accept=".json"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void load(f);
            }}
          />
        </label>
        {error && <p role="alert">{c.error}</p>}
        {pending && (
          <div>
            <p>
              {t("新增 / 重复", "New / duplicate", "新增 / 重複", "신규 / 중복", "新規 / 重複")} · {pending.added}{" "}
              / {pending.duplicates}
            </p>
            <button
              type="button"
              className="cc-button"
              data-use-merge=""
              disabled={!pending.added || paused}
              onClick={() => {
                onImport({
                  ...book,
                  trial: book.trial ? invalidate(book.trial) : undefined,
                  history: pending.next,
                });
                propose(undefined);
              }}
            >
              {c.confirm}
            </button>
          </div>
        )}
        <details>
          <summary>
            {t(
              "演练格式与分工校验值",
              "Example and assignment check",
              "演練格式與分工校驗值",
              "예시와 분담 확인값",
              "例と分担の確認値",
            )}
          </summary>
          <pre tabIndex={0} data-use-example="" dir="ltr">
            {JSON.stringify(
              {
                format: "studio.work.events.v1",
                binding: book.binding,
                sample: true,
                jobs: [
                  {
                    ...job,
                    extra: true,
                    slot: undefined,
                    events: [{ id: "attempt-1", side: "planned", replay: false }],
                  },
                ],
              },
              null,
              2,
            )}
          </pre>
        </details>
      </details>
      <section className={css.box}>
        <strong>
          {t(
            "仅分享原分工周的粗略计数",
            "Share original-week counts only",
            "僅分享原分工週的粗略計數",
            "기존 주 집계만 공유",
            "変更前の週の概数のみ共有",
          )}
        </strong>
        <button
          type="button"
          className="cc-button"
          data-use-preview-share=""
          aria-expanded={share}
          onClick={() => see(!share)}
        >
          {t("预览摘要", "Preview summary", "預覽摘要", "요약 보기", "概要を確認")}
        </button>
        {share && (
          <>
            <pre tabIndex={0} data-use-bands="" dir="ltr">
              {data}
            </pre>
            <button type="button" className="cc-button" data-use-export="" onClick={download}>
              {t("下载匿名摘要", "Download summary", "下載匿名摘要", "요약 다운로드", "概要を保存")}
            </button>
          </>
        )}
      </section>
      <section className={css.box}>
        <strong>
          {t(
            "清除本分工的记录",
            "Clear this assignment’s entries",
            "清除本分工紀錄",
            "이 분담의 기록 지우기",
            "この分担の記録を削除",
          )}
        </strong>
        <label>
          {c.period}
          <select
            data-use-period=""
            value={period}
            onChange={(e) => {
              pick(e.target.value as typeof period);
              show(false);
            }}
          >
            <option value="both">
              {c.main} + {c.period}
            </option>
            <option value="base">{c.main}</option>
            <option value="trial">{c.period}</option>
          </select>
        </label>
        <div className={css.columns}>
          <label>
            {t("起始日", "From day", "起始日", "시작일", "開始日")}
            <select
              data-use-from=""
              value={first}
              onChange={(e) => {
                from(+e.target.value);
                show(false);
              }}
            >
              {days}
            </select>
          </label>
          <label>
            {t("结束日", "Through day", "結束日", "종료일", "終了日")}
            <select
              data-use-to=""
              value={last}
              onChange={(e) => {
                to(+e.target.value);
                show(false);
              }}
            >
              {days}
            </select>
          </label>
        </div>
        <button
          className="cc-button"
          type="button"
          data-use-erase=""
          disabled={busy || !plan || (!plan.records && !plan.dependent && !disk?.records && !disk?.dependent)}
          onClick={() => show(true)}
        >
          {t("预览影响", "Preview deletion", "預覽影響", "삭제 영향 보기", "削除対象を確認")}
        </button>
        {preview && plan && (
          <div role="status">
            <p>
              {t("工作 / 历史条目", "Jobs / revisions", "工作 / 歷程項", "작업 / 변경 이력", "作業 / 履歴")} ·{" "}
              {plan.records} / {plan.revisions}
            </p>
            {disk && (
              <p>
                {t(
                  "本机存档中的工作 / 修订",
                  "Saved jobs / revisions",
                  "本機存檔工作 / 修訂",
                  "기기에 저장된 작업 / 수정",
                  "端末の作業 / 履歴",
                )}{" "}
                · {disk.records} / {disk.revisions}
              </p>
            )}
            {(plan.dependent || disk?.dependent) && (
              <p>
                {t(
                  "依赖这些记录的结论将撤下。",
                  "Dependent decisions will be withdrawn.",
                  "相關結論將撤下。",
                  "관련 판단이 철회됩니다.",
                  "関連する判断を取り下げます。",
                )}
              </p>
            )}
            <p>
              {t(
                "清除后不能撤销。已有本机存档将同步更新。",
                "Cannot be undone. Existing local copies will also be updated.",
                "無法復原，本機存檔同步更新。",
                "되돌릴 수 없습니다. 기기 저장본도 갱신됩니다.",
                "取り消せません。保存済みの記録にも反映します。",
              )}
            </p>
            <div className={ui.actions}>
              <button
                type="button"
                className="cc-button"
                data-use-purge=""
                onClick={() => onWrite(plan.next, true, disk?.next)}
              >
                {t("确认清除", "Confirm deletion", "確認清除", "삭제 확인", "削除を確定")}
              </button>
              <button type="button" className="cc-link" data-use-cancel-clear="" onClick={() => show(false)}>
                {c.cancel}
              </button>
            </div>
          </div>
        )}
      </section>
    </section>
  );
}
