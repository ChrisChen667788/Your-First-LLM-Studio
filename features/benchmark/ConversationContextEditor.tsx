"use client";
import React from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import {
  CONVERSATION_PROMPT_LIMIT,
  MAX_EXCERPTS,
  excerptLines,
  numberedLine,
  type ConversationContext,
} from "./conversation-context";
import { categories, conversationProblem } from "./conversation-copy";
import type { Question } from "./conversation-view";
import styles from "./AnswerContract.module.css";
import local from "./ConversationQuestions.module.css";

const textProps = {
  dir: "auto",
  autoComplete: "off",
  autoCorrect: "off",
  spellCheck: false,
  maxLength: CONVERSATION_PROMPT_LIMIT,
} as const;

type Props = { row: Question; disabled: boolean; onChange: (next: ConversationContext) => void };

export function ConversationContextEditor({ row, disabled, onChange }: Props) {
  const t = useInterfaceText();
  const current = row.context ?? {};
  const mode = current.mode ?? (row.dependent ? row.edited ? "rewrite" : "pending" : "");
  const lines = excerptLines(current.excerpts);
  const chosen = Number(current.citation) - 1;
  const prompt = row.preview ?? row.prompt.trim();
  const premise = t("共用前提", "Shared premise", "共用前提", "공통 전제", "共通の前提");
  const rewrite = t("改写为独立题", "Rewrite as standalone", "改寫為獨立題", "독립 질문으로 수정", "単独の質問に書き換え");
  function changeMode(next: ConversationContext["mode"]) {
    onChange({ ...current, mode: next, premise: undefined });
  }
  return (
    <fieldset className={local.context} disabled={disabled} data-context-editor>
      <legend>{t("补全题目", "Complete the question", "補全題目", "질문 보완", "質問を補う")}</legend>
      <div className={styles.filters}>
        <label>
          {t("上文", "Prior context", "上文", "앞 문맥", "前の文脈")}
          <select
            data-followup-mode
            value={mode}
            onChange={(e) => changeMode((e.target.value || undefined) as ConversationContext["mode"])}
          >
            {!row.dependent && <option value="">{t(...categories.independent)}</option>}
            <option value="pending">{t(...categories.pending)}</option>
            <option value="rewrite">{rewrite}</option>
            <option value="premise">{premise}</option>
            <option value="defer">{t(...categories.deferred)}</option>
          </select>
        </label>
        {mode !== "defer" && (
          <label>
            {t("材料与判分", "Source and scoring", "材料與評分", "자료 및 채점", "資料と採点")}
            <select
              data-material-mode
              value={current.material ?? ""}
              onChange={(e) => {
                const material = (e.target.value || undefined) as ConversationContext["material"];
                onChange({ ...current, material, excerpts: material ? current.excerpts : undefined, citation: undefined, answer: undefined });
              }}
            >
              <option value="">{t("不依赖材料", "No source needed", "不依賴材料", "자료 없음", "資料は不要")}</option>
              <option value="read">{t("附材料 · 人评", "Excerpts · manual", "附材料 · 人評", "자료 · 직접 평가", "資料あり・手動評価")}</option>
              <option value="support">{t("逐字引用", "Exact citation", "逐字引用", "직접 인용", "原文を引用")}</option>
              <option value="absent">{t("无依据时拒答", "Abstain if unsupported", "無依據時拒答", "근거 없으면 답변 보류", "根拠なしで回答を控える")}</option>
            </select>
          </label>
        )}
      </div>
      {mode === "premise" && (
        <>
          <label>
            {premise}
            <textarea
              {...textProps}
              data-shared-premise
              rows={3}
              value={current.premise ?? ""}
              onChange={(e) => onChange({ ...current, premise: e.target.value })}
            />
          </label>
          <div className={local.heading}>
            <span>{t("仅用你填写的内容。", "Only what you type is used.", "僅用你填寫的內容。", "직접 입력한 내용만 사용합니다.", "入力した内容だけを使います。")}</span>
            <button className="analysis-action" type="button" data-premise-withdraw onClick={() => changeMode("pending")}>
              {t("撤回前提", "Remove premise", "撤回前提", "전제 삭제", "前提を削除")}
            </button>
          </div>
        </>
      )}
      {mode !== "defer" && current.material && (
        <>
          <label>
            {t("必要片段，每行一段", "Essential excerpts, one per line", "必要片段，每行一段", "필요한 자료를 한 줄씩 입력", "必要な抜粋を 1 行ずつ入力")} · {lines.length} / {MAX_EXCERPTS}
            <textarea
              {...textProps}
              data-material-excerpts
              rows={4}
              value={current.excerpts ?? ""}
              onChange={(e) => onChange({ ...current, excerpts: e.target.value, citation: undefined, answer: undefined })}
            />
          </label>
          <p>{t(
            "不要粘贴路径或文件名。只按粘贴顺序编号。",
            "Leave out paths and file names. Lines are numbered in order.",
            "請勿貼上路徑或檔名。僅依貼上順序編號。",
            "경로나 파일명은 제외하세요. 입력 순서대로 번호를 붙입니다.",
            "パスやファイル名を除いてください。入力順に番号を付けます。",
          )}</p>
          {current.material === "support" && (
            <div className={styles.filters}>
              <label>
                {t("引用段号", "Supporting line", "引用段號", "근거 번호", "引用する行")}
                <select
                  data-citation-number
                  disabled={!lines.length || lines.length > MAX_EXCERPTS}
                  value={current.citation ?? ""}
                  onChange={(e) => onChange({ ...current, citation: e.target.value, answer: undefined })}
                >
                  <option value="">{t("选择段号", "Select a line", "選擇段號", "번호 선택", "行を選択")}</option>
                  {lines.slice(0, MAX_EXCERPTS).map((_, i) => <option key={i} value={i + 1}>[{i + 1}]</option>)}
                </select>
              </label>
              <label>
                {t("标准答案 · 不发给模型", "Expected answer · kept from models", "標準答案 · 不傳給模型", "정답 · 모델에 전송 안 함", "正解・モデルには送信しません")}
                <textarea
                  {...textProps}
                  rows={1}
                  disabled={!lines[chosen]}
                  data-exact-answer
                  value={current.answer ?? ""}
                  onChange={(e) => onChange({ ...current, answer: e.target.value })}
                />
              </label>
            </div>
          )}
          {current.material === "support" && lines[chosen] && (
            <p className={local.info} dir="auto" data-citation-source>{numberedLine(lines[chosen], chosen)}</p>
          )}
          {current.material === "absent" && (
            <p>{t(
              "请确认材料无法回答此题。仅当 answer 和 quote 均为 null 时通过。",
              "Confirm that the excerpts cannot answer the question. Both answer and quote must be null.",
              "請確認材料無法回答此題。僅當 answer 和 quote 均為 null 時通過。",
              "자료에 답이 없는지 확인하세요. answer와 quote가 모두 null이어야 합니다.",
              "資料に答えがないことを確認してください。answer と quote が両方 null の場合のみ合格です。",
            )}</p>
          )}
        </>
      )}
      {row.issue ? (
        <p role="status" className={row.issue === "deferred" ? undefined : styles.error} data-context-issue={row.issue}>
          {conversationProblem(row.issue, t)}
        </p>
      ) : (row.dependent || current.mode || current.material) && (
        <details className={local.preview} data-context-preview>
          <summary>
            {t("对照双方题面", "Compare input previews", "對照雙方題面", "두 입력 비교", "両方の入力を確認")} · {prompt.length} / {CONVERSATION_PROMPT_LIMIT}
          </summary>
          <div className={styles.cards}>
            {["A", "B"].map((side) => (
              <div key={side} className={styles.card}>
                <strong>{side}</strong>
                <pre tabIndex={0} dir="auto" data-context-side={side}>{prompt}</pre>
              </div>
            ))}
          </div>
        </details>
      )}
    </fieldset>
  );
}
