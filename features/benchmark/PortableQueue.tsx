import { useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import type { PortablePlan, PortableStage, PortableSide } from "./portable-types";
import type { historyBudget } from "./portable-history";
import { splitBudget, queueLimit, preflightFiles, type QueueItem } from "./portable-queue";
import { useFocusAfterAction } from "./useFocusAfterAction";
import css from "./PortableReview.module.css";

export function saveLocal(data: string, name: string) {
  const url = URL.createObjectURL(
    new Blob([data], { type: name.endsWith(".jsonl") ? "application/x-ndjson" : "application/json" }),
  );
  try {
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }
}

type Budget = ReturnType<typeof historyBudget>;
export function RetryFiles({ plan, budget }: { plan: PortablePlan; budget: Budget }) {
  const t = useInterfaceText();
  const [size, limit] = useState(16),
    [count, cap] = useState(4);
  const [allow, consent] = useState(false),
    [status, report] = useState<"ok" | "failed">();
  const chunks = splitBudget(plan, budget, size * 1024, count);
  function clear() {
    consent(false);
    report(undefined);
  }
  if (!chunks.length) return null;
  return (
    <details
      data-queue-split=""
      className={css.card}
      onToggle={(e) => {
        if (e.target === e.currentTarget && !e.currentTarget.open) clear();
      }}
    >
      <summary>
        {t("分批保存送测题", "Save retest batches", "分批儲存送測題", "재시험 배치 저장", "再テストを分割保存")} ·{" "}
        {chunks.length}
      </summary>
      <div className={css.scores}>
        <label>
          {t("每批最多题数", "Tasks per batch", "每批最多題數", "배치별 최대 문항 수", "バッチごとの最大課題数")}
          <select
            data-queue-cap=""
            value={count}
            onChange={(e) => {
              clear();
              cap(Number(e.currentTarget.value));
            }}
          >
            {[1, 2, 4, 6, 12].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <label>
          {t("每批上限", "Size limit", "每批上限", "용량 제한", "容量制限")}
          <select
            data-queue-size=""
            value={size}
            onChange={(e) => {
              clear();
              limit(Number(e.currentTarget.value));
            }}
          >
            {[1, 4, 16, 32, 64].map((n) => (
              <option key={n} value={n}>
                {n} KiB
              </option>
            ))}
          </select>
        </label>
      </div>
      <p>
        {t(
          "按原编号保存。请自行核对执行顺序，未包含答案文件。",
          "Uses original IDs. Verify execution order separately. No answer key included.",
          "依原編號儲存。請另行核對執行順序，不含答案檔。",
          "원래 ID로 저장합니다. 실행 순서는 별도로 확인하세요. 정답 파일은 제외됩니다.",
          "元の ID で保存します。実行順は別途ご確認ください。正解ファイルは含みません。",
        )}
      </p>
      <label className={css.confirm}>
        <input type="checkbox" data-queue-allow="" checked={allow} onChange={(e) => consent(e.target.checked)} />
        {t(
          "允许本次下载编号和完整明文题面",
          "Allow IDs and plaintext prompts for this download",
          "允許本次下載編號及明文題面",
          "이번 다운로드에 ID 및 평문 문항 포함",
          "今回の保存に ID と平文の課題を含める",
        )}
      </label>
      {chunks.map(({ bytes, side, lines, data, oversize }, i) => (
        <div key={i} className={css.batch} data-queue-slice={i + 1}>
          <span>
            {side} · {lines.map((n) => "#" + n).join(" · ")} · {bytes} B
          </span>
          {oversize ? (
            <span role="alert">
              {t(
                "单题超限，请调高上限",
                "Task too large. Raise the limit.",
                "單題超限，請調高上限",
                "문항이 너무 큽니다. 한도를 늘리세요.",
                "上限を超えています。制限を上げてください。",
              )}
            </span>
          ) : (
            <button
              className="analysis-action"
              type="button"
              data-queue-save={i + 1}
              disabled={!allow}
              onClick={() => {
                clear();
                try {
                  saveLocal(data, "retest-" + side + "-" + (i + 1) + ".jsonl");
                  report("ok");
                } catch {
                  report("failed");
                }
              }}
            >
              {t("保存", "Save", "儲存", "저장", "保存")} {side} · {i + 1}
            </button>
          )}
        </div>
      ))}
      {status && (
        <p role="status">
          {status === "ok"
            ? t(
                "已请求下载，请检查保存位置。",
                "Download requested. Check the destination.",
                "已要求下載，請檢查位置。",
                "다운로드 위치를 확인하세요.",
                "保存先をご確認ください。",
              )
            : t(
                "未能保存，请重新确认。",
                "Save failed. Confirm again.",
                "未能儲存，請重新確認。",
                "저장하지 못했습니다. 다시 확인하세요.",
                "保存できません。再度確認してください。",
              )}
        </p>
      )}
    </details>
  );
}

type QueueProps = { plan: PortablePlan; side: PortableSide; accept: (stage: PortableStage) => boolean; last: number };
export function ReplyQueue({ plan, side, accept, last }: QueueProps) {
  const t = useInterfaceText();
  const [items, set] = useState<QueueItem[]>([]),
    [busy, wait] = useState(false),
    [problem, warn] = useState(false);
  const [added, mark] = useState<number>();
  const picker = useRef<HTMLInputElement>(null),
    panel = useRef<HTMLDivElement>(null),
    button = useRef<HTMLButtonElement>(null),
    serial = useRef(0);
  const focusPanel = useFocusAfterAction(panel),
    focusButton = useFocusAfterAction(button);
  function cancel() {
    serial.current++;
    wait(false);
    set([]);
    warn(false);
    mark(undefined);
    focusButton();
  }
  async function read(files: File[]) {
    const token = ++serial.current;
    const current = () => token === serial.current && !!picker.current;
    wait(true);
    warn(false);
    mark(undefined);
    set([]);
    try {
      const result = await preflightFiles(plan, files, current);
      if (result && current()) {
        set(result);
        focusPanel();
      }
    } catch {
      if (current()) {
        warn(true);
        focusButton();
      }
    } finally {
      if (current()) wait(false);
    }
  }
  const messages = {
    read: t("无效或超限", "Invalid or oversized", "無效或超限", "잘못된 형식 또는 크기 초과", "無効または容量超過"),
    mixed: t(
      "批次不符，整份跳过",
      "Wrong batch. File skipped.",
      "批次不符，整份略過",
      "배치 불일치로 파일 제외",
      "バッチ違いのため全件除外",
    ),
    conflict: t("同轮记录冲突", "Conflicting records", "同輪紀錄衝突", "같은 회차의 기록 충돌", "同じ回の記録が競合"),
    choose: t(
      "请单独导入并选择题目或回答",
      "Import separately and choose a task or reply",
      "請單獨匯入並選擇題目或回答",
      "개별로 문항 또는 답변을 선택하세요",
      "個別に読み込み課題または回答を選択",
    ),
  };
  return (
    <div data-queue-input={side} className={css.card}>
      <p>
        {t(
          "每次最多 8 份。仅接受带题号的答卷，逐份预检和确认。",
          "Up to 8 files with task IDs. Review and confirm each separately.",
          "一次最多 8 份。僅限有題號的答卷，逐份確認。",
          "최대 8개 파일입니다. 문항 ID가 있는 답변을 파일별로 확인하세요.",
          "課題 ID 付きの回答を 8 ファイルまで個別に確認します。",
        )}
      </p>
      <input
        hidden
        multiple
        type="file"
        ref={picker}
        data-queue-files=""
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (files.length) void read(files);
        }}
      />
      <div className={css.actions}>
        <button
          type="button"
          className="analysis-action"
          ref={button}
          disabled={busy}
          data-queue-choose=""
          onClick={() => picker.current?.click()}
        >
          {t("选择多份答卷", "Select reply files", "選擇多份答卷", "답변 파일 선택", "回答ファイルを選択")} · {side}
        </button>
        {(busy || !!items.length) && (
          <button type="button" className="analysis-action" data-queue-reset="" onClick={cancel}>
            {t("清空预览", "Clear preview", "清空預覽", "미리보기 지우기", "プレビューを消去")}
          </button>
        )}
      </div>
      {busy && <p role="status">{t("正在预检…", "Checking…", "正在預檢…", "확인 중…", "確認中…")}</p>}
      {problem && (
        <p role="alert">
          {t("文件数上限", "File limit", "檔案數上限", "파일 한도", "ファイル数の上限")} · {queueLimit}
        </p>
      )}
      <div ref={panel} tabIndex={-1}>
        {added !== undefined && (
          <p role="status">
            {t("已导入", "Imported", "已匯入", "가져옴", "読込完了")} · {side} ·{" "}
            {t("来源", "Source", "來源", "출처", "出所")} #{last} ← {t("文件", "File", "檔案", "파일", "ファイル")}{" "}
            {added}
          </p>
        )}
        {items.map(({ number, stage, issue, line }) => (
          <div key={number} className={css.batch} data-queue-preview={number}>
            <span>
              {t("文件", "File", "檔案", "파일", "ファイル")} {number} {line ? " · L" + line : ""}
            </span>
            {issue && <span role="alert">{messages[issue]}</span>}
            {stage && (
              <>
                <span>
                  {t("可导入", "Ready", "可匯入", "가져오기 가능", "読込可能")} {stage.replies.length} ·{" "}
                  {t("未完成", "Unfinished", "未完成", "미완료", "未完了")}{" "}
                  {stage.replies.filter((r) => r.state !== "complete").length} ·{" "}
                  {t("重复", "Duplicates", "重複", "중복", "重複")} {stage.duplicates}
                </span>
                <button
                  className="analysis-action"
                  type="button"
                  data-queue-accept={number}
                  onClick={() => {
                    if (accept(stage)) {
                      mark(number);
                      set(items.filter((i) => i.number !== number));
                      focusPanel();
                    }
                  }}
                >
                  {t("确认文件", "Accept file", "確認檔案", "파일 확인", "ファイルを確定")} {number}
                </button>
              </>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
