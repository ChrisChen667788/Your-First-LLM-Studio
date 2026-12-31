import { useId, useLayoutEffect, useRef, useState } from "react";
import { BatchError, readBatchFile, type BatchProblem } from "./personal-json-batch";
import type { SourceSpan } from "./personal-json-document";
import type { SwitchReplayResult } from "./switch-replay";
import {
  RetestInputError,
  confirmRetest,
  previewRetest,
  retestSides,
  type RetestSide,
  type RetestPreview,
  type RetestResult,
} from "./sparse-retest";
import { RetestFindings } from "./RetestFindings";
import { useFocusAfterAction } from "./useFocusAfterAction";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import pane from "./DeviceInsight.module.css";
import layout from "./PersonalJsonCheck.module.css";
import css from "./PersonalJsonBatch.module.css";

type Props = {
  review: SwitchReplayResult;
  selection: number[];
  notices: Record<BatchProblem, string>;
  close: (pending?: number[]) => void;
  saveCounts: (summary: RetestResult["summary"]) => void;
};
type Source = { text: string; busy?: boolean; error?: BatchProblem };

export function SparseRetest({ review, selection, notices, close, saveCounts }: Props) {
  const t = useInterfaceText(),
    id = useId();
  const [sheets, set] = useState<Record<RetestSide, Source>>({ baseline: { text: "" }, candidate: { text: "" } });
  const [preview, inspect] = useState<RetestPreview>();
  const [result, show] = useState<RetestResult>();
  const tickets = useRef({ baseline: 0, candidate: 0 });
  const fields = useRef<Partial<Record<RetestSide, HTMLTextAreaElement | null>>>({});
  const check = useRef<HTMLDivElement>(null),
    output = useRef<HTMLDivElement>(null);
  const focusCheck = useFocusAfterAction(check),
    focusOutput = useFocusAfterAction(output);
  const names = { baseline: "B″", candidate: "C′" };
  const reasons = {
    conflict: t("编号冲突", "ID conflict", "編號衝突", "ID 충돌", "ID 重複"),
    foreign: t("不在选题中", "Outside selection", "不在選題內", "선택 외 문항", "選択範囲外"),
    unreadable: t("无法配对", "Cannot pair", "無法配對", "연결 불가", "照合不可"),
  };
  useLayoutEffect(() => {
    fields.current.baseline?.focus();
  }, []);
  function update(side: RetestSide, change: Partial<Source>) {
    inspect(undefined);
    show(undefined);
    set((s) => ({ ...s, [side]: { text: s[side].text, ...change } }));
  }
  async function load(side: RetestSide, file: File) {
    const ticket = ++tickets.current[side];
    update(side, { busy: true });
    try {
      const text = await readBatchFile(file);
      if (ticket === tickets.current[side]) update(side, { text });
    } catch (error) {
      if (ticket === tickets.current[side]) update(side, { error: error instanceof BatchError ? error.code : "read" });
    }
  }
  function jump(side: RetestSide, span?: SourceSpan) {
    const input = fields.current[side];
    input?.focus();
    if (input) input.setSelectionRange(span?.start ?? input.value.length, span?.end ?? input.value.length);
  }
  function analyze() {
    for (const side of retestSides) {
      if (sheets[side].busy) return;
      if (sheets[side].error) return jump(side);
    }
    try {
      const next = previewRetest(review, selection, sheets.baseline.text, sheets.candidate.text);
      if (!next) return close();
      inspect(next);
      show(undefined);
      focusCheck();
    } catch (err) {
      if (!(err instanceof RetestInputError)) throw err;
      update(err.side, { error: err.code });
      jump(err.side);
    }
  }
  return (
    <div className={css.root} data-sparse-retest="">
      <strong>
        {t("按选题核对补测", "Check the selected tasks", "依選題核對補測", "선택 문항 재검사", "選択した課題を再検査")}{" "}
        · {selection.length}
      </strong>
      <p>
        {t(
          "选题已锁定。按原设置复测基准 B 和候选 C，保留 custom_id。只在本页核对，无法验证模型或运行设置。",
          "Selection locked. Rerun baseline B and candidate C with the same settings and custom_id. Local checks cannot verify the models or settings.",
          "選題已鎖定。按原設定複測基準 B 和候選 C，保留 custom_id。僅在本頁核對，無法驗證模型或執行設定。",
          "문항이 잠겼습니다. 같은 설정과 custom_id로 기준 B와 후보 C를 다시 실행하세요. 이 페이지에서 모델과 설정은 검증할 수 없습니다.",
          "課題を固定しました。同じ設定と custom_id で基準 B と候補 C を再実行してください。このページではモデルや設定を検証できません。",
        )}
      </p>
      <div className={layout.editors}>
        {retestSides.map((side) => {
          const item = sheets[side];
          return (
            <div key={side}>
              <label className={"analysis-action " + css.picker}>
                {t("读取", "Load", "讀取", "열기", "読込")} · {names[side]}
                <input
                  type="file"
                  className="sr-only"
                  accept=".jsonl,.ndjson,application/x-ndjson"
                  data-retest-file={side}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) void load(side, file);
                  }}
                />
              </label>
              <label className={css.label}>
                {names[side]} · JSONL
                <textarea
                  rows={3}
                  dir="ltr"
                  ref={(n) => {
                    fields.current[side] = n;
                  }}
                  data-retest-input={side}
                  aria-invalid={!!item.error}
                  aria-describedby={item.error ? id + side : undefined}
                  autoComplete="off"
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  value={item.text}
                  onChange={(e) => {
                    ++tickets.current[side];
                    update(side, { text: e.target.value });
                  }}
                />
              </label>
              {item.busy && <span role="status">{t("读取中…", "Reading…", "讀取中…", "읽는 중…", "読込中…")}</span>}
              {item.error && (
                <p className={layout.fault} data-retest-error={item.error} id={id + side} role="alert">
                  {notices[item.error]}
                </p>
              )}
            </div>
          );
        })}
      </div>
      <div className={pane.flex}>
        <button
          type="button"
          className="analysis-action"
          data-retest-inspect=""
          onClick={analyze}
          disabled={retestSides.some((s) => sheets[s].busy)}
        >
          {t("核对编号", "Check IDs", "核對編號", "ID 확인", "ID を照合")}
        </button>
        <button type="button" className="analysis-action" data-retest-reset="" onClick={() => close()}>
          {t(
            "清空补测并解锁",
            "Clear retest and unlock",
            "清空補測並解鎖",
            "재검사 지우고 잠금 해제",
            "再検査を消去して解除",
          )}
        </button>
      </div>
      {preview && (
        <div ref={check} tabIndex={-1} data-retest-preview="">
          <p role="status">
            {t("可判定", "Scorable", "可判定", "판정 가능", "判定可能")} · B″ {preview.reviewed.baseline}/
            {selection.length} · C′ {preview.reviewed.candidate}/{selection.length}
          </p>
          {preview.issues.length > 0 ? (
            <div className={css.issues}>
              <p role="alert">
                {t(
                  "请先修正未配对行",
                  "Fix unpaired rows first",
                  "請先修正未配對行",
                  "연결되지 않은 행을 수정하세요",
                  "未対応の行を修正してください",
                )}{" "}
                · {preview.issues.length}
              </p>
              {preview.issues.map(({ side, reason, span }) => (
                <div key={side + span.line}>
                  <button
                    type="button"
                    className="analysis-action"
                    data-retest-problem={reason}
                    onClick={() => jump(side, span)}
                  >
                    {names[side]} #{span.line} · {reasons[reason]}
                  </button>
                </div>
              ))}
            </div>
          ) : (
            !result && (
              <button
                type="button"
                className="analysis-action"
                data-retest-confirm=""
                onClick={() => {
                  const next = confirmRetest(preview);
                  if (next) {
                    show(next);
                    focusOutput();
                  }
                }}
              >
                {t(
                  "对照上次结果",
                  "Compare with previous answers",
                  "對照上次結果",
                  "이전 결과와 비교",
                  "前回の結果と比較",
                )}
              </button>
            )
          )}
        </div>
      )}
      {result && (
        <div ref={output} tabIndex={-1} data-retest-output="">
          <RetestFindings
            result={result}
            jump={jump}
            narrow={() => close(result.pending)}
            save={() => saveCounts(result.summary)}
          />
        </div>
      )}
    </div>
  );
}
