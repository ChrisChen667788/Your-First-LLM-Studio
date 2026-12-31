"use client";
import { useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { reviewText } from "./recheck-text";
import { progressOf, type Loaded, type Side } from "./recheck-review";
import type { Alias, configComparison } from "./recheck-config";
import css from "./Recheck.module.css";
import pane from "./PortableReview.module.css";
import { useFocusAfterAction } from "./useFocusAfterAction";

const protocol = {
  chat: "Chat Completions",
  sse: "Chat SSE",
  ndjson: "Ollama NDJSON",
  ollama: "Ollama",
  responses: "Responses",
  lmstudio: "LM Studio",
  messages: "messages",
  unknown: "—",
};
type Props = { side: Side; source?: Loaded; pick: (config: boolean) => void; remove: () => void };
export function RecheckRecord({ source, side, pick, remove }: Props) {
  const t = useInterfaceText(),
    c = reviewText(t);
  const v = source?.trace,
    p = source?.profile;
  const [show, set] = useState(false);
  const [selected, select] = useState<number>();
  const back = useRef<HTMLButtonElement | null>(null);
  const issue = useRef<HTMLDivElement | null>(null);
  const focusIssue = useFocusAfterAction(issue);
  const index = v?.calls.findIndex((c) => c.state !== "returned") ?? -1;
  const locate = t("定位首个异常", "Locate first issue", "定位第一個異常", "첫 문제로 이동", "最初の問題へ");
  function closeIssue() {
    select(undefined);
    back.current?.focus();
  }
  return (
    <section className={css.slot} data-review-side={side} data-filled={!!source}>
      <header className={css.head}>
        <strong>
          {side}{" "}
          {v ? (
            <> · {protocol[v.kind]}</>
          ) : (
            <>
              {" "}
              ·{" "}
              {side === "A"
                ? t("原记录", "Original", "原記錄", "기존 기록", "元の記録")
                : t(
                    "对照记录（可选）",
                    "Comparison (optional)",
                    "對照記錄（選填）",
                    "비교 기록(선택)",
                    "比較用の記録（任意）",
                  )}
            </>
          )}
        </strong>
        <button type="button" data-review-open={side} className="analysis-action" onClick={() => pick(false)}>
          {source ? c.replace : c.open} {side}
        </button>
      </header>
      {v && (
        <>
          <div data-review-stage={progressOf(v)} className={css.phase}>
            <div className={css.head}>
              <strong>{v.problem ? c.problem[v.problem] : c.phase[progressOf(v)]}</strong>
              {index >= 0 && (
                <button
                  type="button"
                  ref={back}
                  className="analysis-action"
                  data-review-locate={side}
                  onClick={() => {
                    if (selected === index) {
                      issue.current?.focus();
                      return;
                    }
                    select(index);
                    focusIssue();
                  }}
                >
                  {locate}
                </button>
              )}
            </div>
            <span>
              {c.line} {v.line}
              {!v.problem && (
                <>
                  {" "}
                  · {c.calls} {v.calls.length}
                </>
              )}
            </span>
          </div>
          {!v.problem && (
            <>
              <div className={css.steps}>
                {v.calls.map((call, i) => (
                  <div key={i} className={css.step} data-review-call={call.state}>
                    <div className={css.head}>
                      <strong>
                        <bdi>{call.name}</bdi>
                      </strong>
                      <span data-result={call.state}>{c.state[call.state]}</span>
                    </div>
                    <span>
                      {c.message} {call.message} · {c.line} {call.line}
                      {call.argsLine != null && call.argsLine !== call.line && <> / {call.argsLine}</>}
                      {call.endLine != null && call.endLine !== call.line && <> – {call.endLine}</>}
                      {call.resultLine != null && <> → {call.resultLine}</>}
                    </span>
                    {selected === i && (
                      <div
                        className={css.issue}
                        data-review-issue={side}
                        ref={issue}
                        tabIndex={-1}
                        onKeyDown={(e) => {
                          if (e.key === "Escape") {
                            e.preventDefault();
                            closeIssue();
                          }
                        }}
                      >
                        <strong>
                          {c.state[call.state]} · {c.message} {call.resultMessage ?? call.message} · {c.line}{" "}
                          {call.resultLine ?? call.line}
                        </strong>
                        <p>{call.state === "missing" ? c.action.host : c.action.inspect}</p>
                        <button
                          type="button"
                          data-review-back={side}
                          className="analysis-action"
                          onClick={closeIssue}
                        >
                          {t("返回摘要", "Back to summary", "返回摘要", "요약으로 돌아가기", "概要に戻る")}
                        </button>
                      </div>
                    )}
                    {!!call.duplicates && (
                      <span>
                        {" "}
                        · {c.problem.duplicate} × {call.duplicates}
                      </span>
                    )}
                  </div>
                ))}
              </div>
              {!!v.unmatched && (
                <p>
                  {c.problem.ambiguous} · {v.unmatched}
                </p>
              )}
              {v.calls.length > 0 && (
                <p data-review-final={v.final?.trim() ? "present" : "missing"}>
                  {c.final} · {v.final?.trim() ? t("已收到", "Present", "已收到", "수신됨", "受信済み") : c.none}
                </p>
              )}
              <details
                className={css.private}
                data-review-details={side}
                onToggle={(e) => {
                  if (e.currentTarget === e.target) set(e.currentTarget.open);
                }}
              >
                <summary>
                  {c.argument} · {c.final}
                </summary>
                {show && (
                  <>
                    {v.model && (
                      <p>
                        {t("记录中的模型", "Recorded model", "記錄中的模型", "기록된 모델", "記録上のモデル")} ·{" "}
                        <bdi>{v.model}</bdi>
                      </p>
                    )}
                    {v.calls.map((call, i) => (
                      <div key={i}>
                        <bdi>{call.name}</bdi>
                        <pre tabIndex={0} className={pane.logBody} dir="auto">
                          {JSON.stringify({ arguments: call.args, result: call.result }, null, 2)}
                        </pre>
                      </div>
                    ))}
                    {v.final && (
                      <pre className={pane.logBody} tabIndex={0} dir="auto">
                        {v.final}
                      </pre>
                    )}
                  </>
                )}
              </details>
              {p ? (
                <p data-review-policy={p.choice}>
                  {c.choice[p.choice]} {p.target && <bdi>{p.target}</bdi>} · {c.field.tool} {p.tools.length}
                </p>
              ) : (
                <p>{p === null ? c.blocked : c.configMissing}</p>
              )}
              {source?.policyIssue && (
                <strong data-review-policy-issue={source.policyIssue}>
                  {
                    {
                      disabled: t(
                        "请求禁止调用，却出现了调用。",
                        "A call appears despite tools being disabled.",
                        "請求禁止呼叫，卻出現呼叫。",
                        "호출 금지 요청에 호출이 있습니다.",
                        "呼び出し禁止の指定に反してツールを呼び出しています。",
                      ),
                      required: t(
                        "请求要求调用，记录里只有正文。",
                        "A tool was required but only text was returned.",
                        "請求要求呼叫，記錄中只有文字。",
                        "도구가 필수이나 텍스트만 반환했습니다.",
                        "ツール必須ですが本文しかありません。",
                      ),
                      named: t(
                        "首轮调用与指定工具不符。",
                        "First call does not match the required tool.",
                        "首輪呼叫與指定工具不符。",
                        "첫 호출이 지정 도구와 다릅니다.",
                        "初回の呼び出しが指定と異なります。",
                      ),
                      undeclared: t(
                        "首轮调用的工具未列在请求中。",
                        "An initial call uses an undeclared tool.",
                        "首輪呼叫的工具未列於請求中。",
                        "첫 호출의 도구가 요청에 없습니다.",
                        "初回のツールはリクエストで未定義です。",
                      ),
                    }[source.policyIssue]
                  }
                </strong>
              )}
              {p && (
                <details>
                  <summary>{c.field.tool}</summary>
                  {p.tools.map((d) => (
                    <p key={d.name}>
                      <bdi>{d.name}</bdi>
                    </p>
                  ))}
                </details>
              )}
            </>
          )}
          <div className={css.buttons}>
            {!v.problem && (p === undefined || source?.requestDigest) && (
              <button
                type="button"
                className="analysis-action"
                data-review-config={side}
                onClick={() => pick(true)}
              >
                {c.config} {side}
              </button>
            )}
            <button className="analysis-action" type="button" data-review-remove={side} onClick={remove}>
              {c.remove} {side}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
export function Conditions({
  comparison: diff,
  toggle,
  same,
  confirm,
  fair,
}: {
  comparison: ReturnType<typeof configComparison>;
  toggle: (x: Alias) => void;
  same: boolean;
  confirm: (checked: boolean) => void;
  fair: boolean;
}) {
  const t = useInterfaceText(),
    c = reviewText(t);
  return (
    <section className={css.conditions} data-review-fair={String(fair)}>
      {diff.proposed.map((l) => (
        <label key={l.from} className={css.check}>
          <input
            type="checkbox"
            data-review-alias=""
            checked={diff.links.includes(l)}
            onChange={() => toggle(l)}
          />
          <span>
            {t(
              "仅本次视为同名",
              "Treat as aliases for this review",
              "只在這次視為同名",
              "이번 검토에서만 별칭으로 처리",
              "今回のみ同一名として扱う",
            )}{" "}
            ·{" "}
            <bdi>
              {l.from} → {l.to}
            </bdi>
          </span>
        </label>
      ))}
      <label className={css.check}>
        <input
          type="checkbox"
          data-review-task=""
          checked={same}
          onChange={(e) => confirm(e.currentTarget.checked)}
        />
        <span>
          {t(
            "我已核对两份记录来自同一项任务",
            "I checked that the records cover the same task",
            "已確認兩份記錄來自同一項任務",
            "두 기록이 같은 작업인지 확인했습니다",
            "同じタスクの記録であることを確認しました",
          )}
        </span>
      </label>
      <p>
        {fair
          ? t(
              "可按相同判据复核，仍需检查工具返回的内容。",
              "Ready for a shared rule. Check the tool results too.",
              "可用同一判準核對，仍須檢查工具回傳內容。",
              "같은 규칙을 적용할 수 있습니다. 도구 결과도 확인하세요.",
              "共通のルールで確認できます。ツールの結果も確認してください。",
            )
          : t(
              "先分别核对。请确认任务、工具声明、调用策略和两份不同的原件。",
              "Review each side separately. Verify the task, declarations, policy and two distinct source records.",
              "先分別核對。請確認任務、工具宣告、呼叫策略和兩份不同原件。",
              "개별 확인만 가능합니다. 작업, 도구 정의, 정책과 두 원본을 확인하세요.",
              "個別に確認してください。タスク、ツール定義、方針、異なる原本 2 件を確認してください。",
            )}
      </p>
      {!!diff.changes.length && (
        <details data-review-changes="">
          <summary>
            {t("配置差异", "Configuration differences", "設定差異", "설정 차이", "設定の違い")} ·{" "}
            {diff.changes.length}
          </summary>
          <ul>
            {diff.changes.map(({ name, path, field }, i) => (
              <li key={i} data-change={field}>
                {c.field[field]}{" "}
                <bdi>
                  {name}
                  {path}
                </bdi>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
