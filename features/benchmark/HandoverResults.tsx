"use client";
import { useRef } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import type { Side } from "./recheck-review";
import { firstGap, type Turn, type TurnSelection } from "./handover-check";
import type { Checklist } from "./handover-files";
import { ReceiptLink } from "./LineageDesk";
import { HandoverField } from "./HandoverField";
import { HandoverInput } from "./HandoverInput";
import { handoverText } from "./handover-text";
import { turnLabels } from "./handover-labels";
import css from "./Handover.module.css";

export function HandoverResults({
  report: r,
  checklist: q,
  set,
  side,
}: {
  report: Turn;
  checklist: Checklist;
  set: (v: TurnSelection) => void;
  side: Side;
}) {
  const t = useInterfaceText(),
    c = handoverText(t),
    l = turnLabels(t);
  const { call, match: m, next, selection: s, files, chain } = r;
  const gap = firstGap(r, q.requireInput, q.verifyField, q.checkRepeat);
  const origin = useRef<HTMLButtonElement>(null),
    destination = useRef<HTMLDivElement>(null);
  const route = r.branchChain ?? chain;
  return (
    <>
      <div className={css.head}>
        <strong data-turn-status-code={m.status}>{l.status[m.status]}</strong>
        <button
          className="analysis-action"
          type="button"
          ref={origin}
          data-turn-locate={side}
          onClick={() => destination.current?.focus()}
        >
          {c.locate}
        </button>
      </div>
      <p>
        {next.protocol} · {next.messages} {c.message} · {c.link} · <b data-turn-link={m.link}>{l.link[m.link]}</b>
      </p>
      {!!m.locations.length && (
        <details data-turn-locations={side}>
          <summary>
            {c.recorded} · {m.locations.length}
          </summary>
          {m.locations.map((p, i) => (
            <p key={i}>
              {p.role} · {c.message} {p.message} · {c.line} {p.line}
            </p>
          ))}
        </details>
      )}
      {(m.link === "none" || s.manual) && (
        <label className={css.check}>
          <input
            type="checkbox"
            data-turn-manual={side}
            checked={!!s.manual}
            onChange={(e) => set({ ...s, manual: e.currentTarget.checked, mapping: undefined })}
          />
          {c.manual}
        </label>
      )}
      {next.stringified && <p>{c.wrapped}</p>}
      {(!!next.previousId || r.history.length > 0) && (
        <div className={css.path} data-turn-chain={chain.state}>
          <b>{l.chain[chain.state]}</b>
          {r.priorCall && (
            <p>
              {t(
                "前序文件含对应调用，服务是否恢复仍待核对。",
                "Prior call found. Server restoration is unverified.",
                "前序檔案有對應呼叫，伺服器是否還原仍待確認。",
                "이전 호출이 있으나 서버 복원은 미확인입니다.",
                "以前の呼び出しを確認。サーバー側の復元は未確認です。",
              )}
            </p>
          )}
          {!!chain.branches.length && (
            <label>
              {c.branch}
              <select
                data-turn-branch={side}
                value={s.branch ?? ""}
                onChange={(e) => set({ ...s, branch: e.currentTarget.value || undefined })}
              >
                <option value="">{c.active}</option>
                {chain.branches.map((p) => {
                  const i = r.history.indexOf(p);
                  return (
                    <option key={i} value={files.parents[i].digest}>
                      #{i + 1} · {p.messages} {c.message}
                    </option>
                  );
                })}
              </select>
            </label>
          )}
          <p data-turn-path={side}>
            {r.branchChain ? c.branch : c.active} · {l.chain[route.state]} ·{" "}
            {route.parents.map((p) => "#" + (r.history.indexOf(p) + 1)).join(" → ") || "—"}
          </p>
          {chain.duplicate && <p>{c.duplicate}</p>}
        </div>
      )}
      {m.repeated > 0 && (
        <p data-turn-duplicate="">
          {c.repeatIn} · {m.repeated}
        </p>
      )}
      {r.response && (
        <p data-turn-answer={r.verdict}>
          {l.verdict[r.verdict]} · {c.answerOnly} {!r.response.bound && c.unbound}
        </p>
      )}
      {r.repeated > 0 && (
        <p data-turn-repeat={r.repeated}>
          {c.repeat} × {r.repeated}
        </p>
      )}
      {(r.repeated > 0 || m.repeated > 0 || q.access === "write") && <ReceiptLink side={side} index={s.call} />}
      {(q.access === "write" || (r.stats.repeat && q.access === "unknown")) && (
        <p className={css.risk} data-turn-risk={call.state}>
          {r.stats.repeat && c.risk}{" "}
          {call.state === "returned" ? c.returnedWrite : call.state === "failed" ? c.failedWrite : c.unknownWrite}
        </p>
      )}
      {m.result && !r.stats.conflict && (
        <HandoverField input={r.fieldInput} mapping={s.mapping} onChange={(mapping) => set({ ...s, mapping })} />
      )}
      {r.input && <HandoverInput report={r.input} />}
      <div
        className={css.gap}
        data-turn-gap={gap}
        tabIndex={-1}
        ref={destination}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            origin.current?.focus();
          }
        }}
      >
        <strong>{l.gap[gap]}</strong>
        <button
          className="analysis-action"
          type="button"
          data-turn-back={side}
          onClick={() => origin.current?.focus()}
        >
          {c.back}
        </button>
      </div>
    </>
  );
}
