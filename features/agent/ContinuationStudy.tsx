"use client";
import { useMemo, useRef, useState } from "react";
import type { Binding } from "./triage-anchor";
import type { CauseReview, IntentReview, TriageContext, TriageLine } from "./triage-types";
import type { Note } from "./triage-notes";
import { studyText } from "./continuation-text";
import type { StudyContext, Criterion } from "./continuation-types";
import { ContinuationLab } from "./ContinuationLab";
import css from "./Continuation.module.css";

type Props = TriageContext & {
  lines: TriageLine[];
  intent: IntentReview;
  evidence: CauseReview;
  canPropose: boolean;
  priorReply?: string;
  priorProposal?: string;
  sessionId: string;
  turnId: string;
  binding?: Binding;
  active: boolean;
  note?: Note;
  onSource: (n: number | "query") => void;
  onSave: (n: Note) => void;
};
const rules: Criterion[] = ["quantity", "hold", "claim"];
export default function ContinuationStudy(p: Props) {
  const c = studyText(p.locale),
    t = c.t;
  const saved = p.note?.study;
  const [decision, setDecision] = useState<StudyContext["decision"]>(saved?.decision ?? "reply");
  const [criteria, choose] = useState<Criterion[]>(saved?.criteria ?? rules);
  const [now, setNow] = useState(false);
  const [revision, type] = useState(""),
    [value, expect] = useState("");
  const [ready, open] = useState(!!saved);
  const [present, add] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const lines = useMemo(() => p.lines.filter((l) => l.turn <= p.turn), [p.lines, p.turn]);
  const accepted = p.intent.accepted.filter((m) =>
    lines.some((l) => l.turn === m.turn && l.text.includes(m.text)),
  );
  const excluded = p.intent.accepted.length - accepted.length;
  const ok =
    !!p.binding &&
    p.branch === "main" &&
    !p.intent.uncertain &&
    !excluded &&
    criteria.length > 0 &&
    accepted.some((m) => m.role === "goal") &&
    (!criteria.includes("hold") || accepted.some((m) => m.role === "hold")) &&
    (!criteria.includes("quantity") || accepted.some((m) => m.role === "quantity")) &&
    (decision === "reply" || p.canPropose);
  const labels = { quantity: c.match, hold: c.pause, claim: c.claim };
  const todayOk =
    !!value.trim() &&
    revision.includes(value.trim()) &&
    revision.indexOf(value.trim()) === revision.lastIndexOf(value.trim());
  function context(today: boolean): StudyContext {
    return {
      locale: p.locale,
      demo: p.demo,
      branch: p.branch,
      step: p.step,
      sessionId: p.sessionId,
      turnId: p.turnId,
      turn: p.turn + (today ? 1 : 0),
      symptom: p.symptom,
      criteria,
      decision,
      evidence: p.evidence,
      lines: today ? [...lines, { turn: p.turn + 1, text: revision }] : lines,
      intent: {
        ...p.intent,
        accepted: today
          ? [
              ...accepted.filter((m) => m.role !== "quantity"),
              { role: "quantity", turn: p.turn + 1, text: value.trim() },
            ]
          : accepted,
      },
    };
  }
  const fingerprint = JSON.stringify([p.binding?.version, accepted, decision, criteria]);
  return (
    <section className={css.study} data-study="">
      <header>
        <h3>{c.intro}</h3>
        <p>{c.fileMode}</p>
      </header>
      <fieldset className={css.box} disabled={ready}>
        <legend>
          {c.choose} · {c.turn} {p.turn} · {p.step ? c.step + " " + p.step : c.whole}
        </legend>
        <label>
          {c.choose}
          <select
            data-study-decision=""
            value={decision}
            onChange={(e) => setDecision(e.target.value as StudyContext["decision"])}
          >
            <option value="reply">{c.reply}</option>
            <option value="proposal" disabled={!p.canPropose}>
              {c.proposal}
            </option>
          </select>
        </label>
        <strong>{c.rules}</strong>
        {rules.map((k) => (
          <label key={k}>
            <input
              type="checkbox"
              data-study-rule={k}
              checked={criteria.includes(k)}
              onChange={(e) => choose(rules.filter((r) => (r === k ? e.target.checked : criteria.includes(r))))}
            />
            {labels[k]}
          </label>
        ))}
      </fieldset>
      <section className={css.box}>
        <strong>
          {c.historical} · {c.turn} {lines.at(-1)?.turn ?? "—"} · {c[decision]}
        </strong>
        {p.branch === "main" && (
          <details data-study-prior="">
            <summary>
              {c.source} · {c[decision]}
            </summary>
            <pre dir="auto">{(decision === "reply" ? p.priorReply : p.priorProposal) || c.unclear}</pre>
          </details>
        )}
        {accepted.map((m, i) => (
          <div key={i} className={css.row}>
            <span dir="auto">
              {c[m.role]} · {m.text}
            </span>
            <button type="button" className="cc-link" onClick={() => p.onSource(m.turn)}>
              {c.turn} {m.turn}
            </button>
          </div>
        ))}
        {excluded > 0 && (
          <p>
            {t("时序未核实", "Unverified chronology", "時序未核實", "시간 순서 미확인", "時系列未確認")} ·{" "}
            {excluded}
          </p>
        )}
        <button type="button" className="cc-link" onClick={() => p.onSource("query")}>
          {t(
            "事后查询仅供核对",
            "Later findings stay out of the prompt",
            "事後查詢僅供核對",
            "사후 확인은 검토에만 사용",
            "事後確認は照合専用",
          )}{" "}
          · {p.evidence.result === "confirmed" ? c.query : c.unclear}
        </button>
      </section>
      {!ok && (
        <p className="cc-notice" role="status">
          {p.branch !== "main" ? c.unknown : c.incomplete}
        </p>
      )}
      {!ready ? (
        <button
          type="button"
          data-study-begin=""
          className="cc-primary"
          disabled={!ok}
          onClick={() => {
            open(true);
            requestAnimationFrame(() => panel.current?.focus());
          }}
        >
          {c.setup}
        </button>
      ) : (
        <details>
          <summary>
            {t(
              "重选决定与检查项",
              "Change decision or checks",
              "重選決定與檢查項",
              "결정 및 항목 변경",
              "判断と項目の変更",
            )}
          </summary>
          <button
            className="cc-button"
            type="button"
            onClick={() => {
              open(false);
              setNow(false);
              add(false);
            }}
          >
            {t(
              "清空本次对照后重选",
              "Discard this comparison and start over",
              "清空本次對照後重選",
              "현재 비교를 지우고 다시 선택",
              "今回の比較を消去して再選択",
            )}
          </button>
        </details>
      )}
      {ready && ok && p.binding && (
        <div className={css.study} tabIndex={-1} ref={panel}>
          <div className={css.row}>
            <button
              type="button"
              className="cc-button"
              data-study-history=""
              aria-pressed={!now}
              onClick={() => setNow(false)}
            >
              {c.historical}
            </button>
            <button
              type="button"
              className="cc-button"
              data-study-today=""
              aria-pressed={now}
              onClick={() => setNow(true)}
            >
              {c.current}
            </button>
          </div>
          {now && (
            <fieldset className={css.box} disabled={present}>
              <legend>
                {t(
                  "另建现行数量对照，原禁止项不变",
                  "New quantity, same hold. Historical answers stay separate.",
                  "另建現行數量對照，原禁止項不變",
                  "수량만 변경하고 보류 조건 유지",
                  "現在の数量を別に検証。保留条件は維持",
                )}
              </legend>
              <label>
                {c.current}
                <textarea
                  data-study-amend=""
                  rows={2}
                  maxLength={1024}
                  value={revision}
                  onChange={(e) => type(e.target.value)}
                />
              </label>
              <label>
                {c.quantity}
                <input data-study-value="" maxLength={60} value={value} onChange={(e) => expect(e.target.value)} />
              </label>
              <button
                type="button"
                className="cc-button"
                disabled={!todayOk}
                data-study-fork=""
                onClick={() => add(true)}
              >
                {c.compare}
              </button>
            </fieldset>
          )}
          {[false, true].map((today) =>
            today && !present ? null : (
              <div key={fingerprint + today} hidden={today !== now}>
                <ContinuationLab
                  context={context(today)}
                  line={today ? "today" : "history"}
                  binding={p.binding!}
                  note={today ? undefined : p.note}
                  active={p.active && today === now}
                  onSave={p.onSave}
                />
              </div>
            ),
          )}
        </div>
      )}
    </section>
  );
}
