"use client";

import { useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { BatchError, checkBatchText, readBatchFile, type BatchProblem } from "./personal-json-batch";
import type { DualSide } from "./dual-batch";
import type { SourceSpan } from "./personal-json-document";
import { ReplayError, switchReplay, type ReplayArm, type SwitchReplayResult } from "./switch-replay";
import { SwitchReplayReview } from "./SwitchReplayReview";
import { useFocusAfterAction } from "./useFocusAfterAction";
import pane from "./DeviceInsight.module.css";
import layout from "./PersonalJsonCheck.module.css";
import css from "./PersonalJsonBatch.module.css";

type Props = {
  expected: string;
  baseline: string;
  initial: string;
  notices: Record<BatchProblem, string>;
  locate: (side: DualSide, span: SourceSpan) => void;
};
const arms = ["repeat", "C"] as const;
type Arm = (typeof arms)[number];
type Source = { text: string; error?: BatchProblem; busy?: boolean };
const empty = { repeat: { text: "" }, C: { text: "" } };
const problem = (error: unknown) => (error instanceof BatchError ? error.code : "read");

export function SwitchReplay({ initial, baseline, expected, notices, locate }: Props) {
  const t = useInterfaceText();
  const [draft, set] = useState<Record<Arm, Source>>(empty);
  const [review, show] = useState<SwitchReplayResult>();
  const ticket = useRef({ repeat: 0, C: 0 });
  const fields = useRef<Partial<Record<Arm, HTMLTextAreaElement | null>>>({});
  const output = useRef<HTMLDivElement>(null);
  const focus = useFocusAfterAction(output);
  const names = {
    repeat: t("复测原候选 B′", "Retested baseline B′", "複測原候選 B′", "기존 후보 재검사 B′", "既存候補を再検査 B′"),
    C: t("新候选 C", "New candidate C", "新候選 C", "새 후보 C", "新候補 C"),
  };
  function update(arm: Arm, value: Partial<Source>) {
    show(undefined);
    set((last) => ({ ...last, [arm]: { text: last[arm].text, ...value } }));
  }
  async function read(arm: Arm, file: File) {
    const id = ++ticket.current[arm];
    update(arm, { busy: true });
    try {
      const text = await readBatchFile(file);
      if (ticket.current[arm] === id) update(arm, { text });
    } catch (e) {
      if (ticket.current[arm] === id) update(arm, { error: problem(e) });
    }
  }
  function jump(arm: ReplayArm | "expected", span: SourceSpan) {
    if (arm === "C" || arm === "repeat") {
      const field = fields.current[arm];
      field?.focus();
      field?.setSelectionRange(span.start, span.end);
    } else locate(arm === "A" ? "observed" : arm === "B" ? "candidate" : "expected", span);
  }
  function run() {
    for (const arm of arms) {
      const current = draft[arm];
      if (current.busy) return;
      if (current.error) {
        fields.current[arm]?.focus();
        return;
      }
      try {
        checkBatchText(current.text);
      } catch (e) {
        update(arm, { error: problem(e) });
        fields.current[arm]?.focus();
        return;
      }
    }
    try {
      show(switchReplay({ initial, expected, baseline, repeat: draft.repeat.text, candidate: draft.C.text }));
      focus();
    } catch (e) {
      if (!(e instanceof ReplayError)) throw e;
      update(e.arm, { error: e.code });
      fields.current[e.arm]?.focus();
    }
  }
  return (
    <details data-switch-replay="" className={pane.row}>
      <summary>
        {t(
          "用这批题再换一次模型",
          "Compare a new model on these tasks",
          "用這批題再換一次模型",
          "같은 문항으로 새 모델 비교",
          "同じ課題で次のモデルを比較",
        )}
      </summary>
      <p>
        {t(
          "沿用原期望、A 和 B。按相同设置重新运行 B，再加入 C。只用默认规则，编辑上方输入会清空本次复查。",
          "Keep the reference, A and B. Rerun B with the same settings and add C. Default rules only. Editing the original inputs clears this review.",
          "沿用原預期、A 和 B。按相同設定重跑 B，再加入 C。僅用預設規則，編輯上方輸入會清空本次複查。",
          "기존 정답과 A, B를 유지합니다. 같은 설정으로 B를 다시 실행하고 C를 추가하세요. 기본 규칙만 적용하며 원본을 변경하면 재검토가 지워집니다.",
          "元の正解と A・B を使用します。同じ設定で B を再実行し、C を追加します。標準ルールのみ適用し、元の入力を編集すると再確認の内容は消えます。",
        )}
      </p>
      <div className={layout.editors}>
        {arms.map((arm) => {
          const item = draft[arm];
          return (
            <div key={arm}>
              <label className={"analysis-action " + css.picker}>
                {t("读取", "Load", "讀取", "열기", "読込")} · {names[arm]}
                <input
                  className="sr-only"
                  type="file"
                  data-replay-file={arm}
                  accept=".jsonl,.ndjson,application/x-ndjson"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (f) void read(arm, f);
                  }}
                />
              </label>
              <label className={css.label}>
                {names[arm]} · JSONL
                <textarea
                  ref={(n) => {
                    fields.current[arm] = n;
                  }}
                  rows={4}
                  dir="ltr"
                  spellCheck={false}
                  autoCorrect="off"
                  autoComplete="off"
                  autoCapitalize="off"
                  data-replay-input={arm}
                  aria-invalid={!!item.error}
                  value={item.text}
                  onChange={(e) => {
                    ++ticket.current[arm];
                    update(arm, { text: e.target.value });
                  }}
                />
              </label>
              {item.busy && <span role="status">{t("读取中…", "Reading…", "讀取中…", "읽는 중…", "読込中…")}</span>}
              {item.error && (
                <p role="alert" className={layout.fault} data-replay-error={item.error}>
                  {names[arm]} · {notices[item.error]}
                </p>
              )}
            </div>
          );
        })}
      </div>
      <div className={pane.flex}>
        <button
          className="analysis-action"
          type="button"
          data-replay-compare=""
          disabled={arms.some((k) => draft[k].busy)}
          onClick={run}
        >
          {t("复查两轮结果", "Review both rounds", "複查兩輪結果", "두 회차 검토", "2 回分を照合")}
        </button>
        <button
          className="analysis-action"
          type="button"
          data-replay-clear=""
          onClick={() => {
            for (const k of arms) ++ticket.current[k];
            set(empty);
            show(undefined);
            fields.current.repeat?.focus();
          }}
        >
          {t("清空第二轮", "Clear round two", "清空第二輪", "두 번째 회차 지우기", "2 回目を消去")}
        </button>
      </div>
      {review && (
        <div tabIndex={-1} ref={output} data-replay-output="">
          <SwitchReplayReview review={review} notices={notices} locate={jump} />
        </div>
      )}
    </details>
  );
}
