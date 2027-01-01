import { useMemo, useState, useRef } from "react";
import { amend, causes, lineage, meaningful, type Sheet, type Draft, type Mark } from "./revision-ledger";
import { carryMarks, eligible, fieldsFor, fullyReviewed, type Originals } from "./revision-review";
import type { RevisionWords } from "./revision-copy";
import type { Delta } from "./revision-diff";
import RevisionDiff from "./RevisionDiff";
import type { CostEvent } from "./revision-cost";
import css from "./Continuation.module.css";
import ui from "./Adoption.module.css";

export type ReviewProps = {
  sheet: Sheet;
  draft: Draft;
  items: Delta[];
  c: RevisionWords;
  originals: Originals;
  locale: string;
  update: (s: Sheet) => boolean;
  event: (k: CostEvent["type"]) => void;
};
export function canInherit(s: Sheet, d: Draft, o: Originals) {
  return !!d.parent && d.order === "known" && fullyReviewed(s, o, d.parent);
}

export function RevisionChecks(p: ReviewProps) {
  const { sheet, draft: d, items, c, originals, locale, update, event } = p,
    { t } = c;
  const exclude = new Set(d.marks.filter((m) => m.cause === "open").map((m) => m.index));
  const [undo, remember] = useState<Mark[]>();
  const prior = canInherit(sheet, d, originals);
  const plan = fieldsFor(items, prior);
  const carryButton = useRef<HTMLButtonElement>(null);
  const undoButton = useRef<HTMLButtonElement>(null);
  const indices = new Map(items.map((v, i) => [v.id, i]));
  const carried = carryMarks(d, items, prior, exclude);
  const count = carried.filter((m) => m.carry).length - d.marks.filter((m) => m.carry).length;
  const issues = useMemo(() => {
    const issueList = new Map<string, string>();
    for (const [k, r] of sheet.drafts.entries()) {
      if (
        r.id === d.id ||
        !lineage(sheet, r.id).every((x) => originals.has(x.id)) ||
        lineage(sheet, r.id).includes(d)
      )
        continue;
      for (const m of r.marks)
        if (m.issue && !issueList.has(m.issue))
          issueList.set(m.issue, "#" + (k + 1) + " · " + (m.index + 1) + " · " + c.causes[m.cause]);
    }
    return issueList;
  }, [sheet, d, originals, c]);
  const marked = new Map(d.marks.map((m) => [m.index, m]));
  function set(mark: Mark) {
    const prev = marked.get(mark.index);
    if (update(amend(sheet, { ...d, marks: d.marks.filter((x) => x.index !== mark.index).concat(mark) }))) {
      event(prev ? "revise" : "check");
      remember(undefined);
    }
  }
  function review(item: Delta) {
    const i = indices.get(item.id)!;
    const mark = marked.get(i);
    const can = eligible(item, prior) && !mark?.carry;
    const removed = item.kind === "removed";
    const uncertain = item.kind === "uncertain";
    return (
      <div className={css.study} data-rv-row={i}>
        {can && (!mark || mark.cause === "open") && (
          <label>
            <input
              type="checkbox"
              data-rv-exclude={i}
              checked={exclude.has(i)}
              onChange={(e) => {
                const next = d.marks.filter((m) => m.index !== i);
                if (e.target.checked) next.push({ index: i, cause: "open" });
                if (update(amend(sheet, { ...d, marks: next }))) {
                  remember(undefined);
                  event("reselect");
                }
              }}
            />
            {t(
              "单独核对，不随组沿用",
              "Review separately",
              "單獨核對，不隨組沿用",
              "개별 확인",
              "一括確認から除外",
            )}
          </label>
        )}
        <label>
          {c.why} · {i + 1} {mark?.carry ? "✓" : ""}
          <select
            data-rv-reason={i}
            value={mark?.cause ?? "open"}
            onChange={(e) => {
              const cause = e.target.value as Mark["cause"];
              const problem = cause === "fact" || cause === "omitted";
              set({
                index: i,
                cause,
                ...(problem
                  ? {
                      issue: crypto.randomUUID(),
                      status: (!d.parent || removed || item.kind === "same"
                        ? "wrong"
                        : "fixed") as Mark["status"],
                    }
                  : {}),
              });
            }}
          >
            {causes
              .filter(
                (k) =>
                  k === "open" ||
                  (removed ? ["cut", "omitted"].includes(k) : !["cut", "omitted"].includes(k)),
              )
              .map((k) => (
                <option key={k} value={k}>
                  {c.causes[k]}
                </option>
              ))}
          </select>
        </label>
        {uncertain && (
          <small>
            {t(
              "范围需人工确认，不自动沿用。",
              "Check the range manually. No automatic reuse.",
              "範圍須人工確認。",
              "범위 직접 확인 필요",
              "範囲を手動で確認してください。",
            )}
          </small>
        )}
        {mark?.issue && (
          <>
            <label>
              {t(
                "同一对象、同一要求",
                "Same subject and requirement",
                "同一對象、同一要求",
                "같은 대상과 요건",
                "同じ対象・同じ要件",
              )}
              <select
                data-rv-issue={i}
                value={issues.has(mark.issue) ? mark.issue : ""}
                onChange={(e) => set({ ...mark, issue: e.target.value || crypto.randomUUID() })}
              >
                <option value="">
                  {t("单独记录", "Separate issue", "單獨記錄", "별도 문제", "別の問題")}
                </option>
                {[...issues].map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            {!removed && d.parent && (
              <label>
                {c.why}
                <select
                  data-rv-status={i}
                  value={mark.status}
                  onChange={(e) => set({ ...mark, status: e.target.value as Mark["status"] })}
                >
                  {Object.entries(c.statusLabels).map(([k, v]) => (
                    <option value={k} key={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </>
        )}
        {mark && mark.cause !== "open" && mark.cause !== "checked" && !removed && (
          <details>
            <summary>
              {t(
                "本段还有其他改动",
                "Other edits here",
                "本段還有其他改動",
                "이 부분의 다른 수정",
                "同じ箇所の他の変更",
              )}
            </summary>
            {(["style", "format", "new", "source"] as const)
              .filter((x) => x !== mark.cause)
              .map((x) => (
                <label key={x}>
                  <input
                    type="checkbox"
                    checked={mark.extra?.includes(x) ?? false}
                    onChange={(e) =>
                      set({
                        ...mark,
                        extra: e.target.checked
                          ? [...(mark.extra ?? []), x]
                          : mark.extra?.filter((v) => v !== x),
                      })
                    }
                  />
                  {c.causes[x]}
                </label>
              ))}
          </details>
        )}
      </div>
    );
  }
  return (
    <div className={css.study}>
      <div className={ui.recap} data-rv-overview="">
        <div className={ui.line}>
          <strong role="status">
            {t("待核对", "To review", "待核對", "검토 대기", "要確認")} ·{" "}
            {items.length - d.marks.filter((m) => items[m.index] && meaningful(items[m.index], m)).length} /{" "}
            {items.length}
          </strong>
          <small>
            {t(
              "原文和范围均未变",
              "Unchanged text and scope",
              "原文與範圍均未變",
              "본문·범위 동일",
              "本文・範囲とも同一",
            )}{" "}
            · {plan.reuse}
          </small>
        </div>
        {plan.reuse > 0 && (
          <div className={css.row}>
            {count > 0 ? (
              <button
                type="button"
                ref={carryButton}
                className="cc-primary"
                data-rv-carry=""
                onClick={() => {
                  if (update(amend(sheet, { ...d, marks: carried }))) {
                    remember(d.marks);
                    requestAnimationFrame(() => undoButton.current?.focus({ preventScroll: true }));
                    event("fill");
                  }
                }}
              >
                {t("确认沿用", "Confirm reuse", "確認沿用", "재사용 확인", "引き継ぎを確認")} · {count}
              </button>
            ) : (
              <small>
                {t("已沿用", "Reused", "已沿用", "재사용", "引継ぎ済み")} ·{" "}
                {d.marks.filter((m) => m.carry).length}
              </small>
            )}
            {undo && (
              <button
                type="button"
                className="cc-button"
                data-rv-undo=""
                ref={undoButton}
                onClick={() => {
                  if (update(amend(sheet, { ...d, marks: undo }))) {
                    remember(undefined);
                    event("undo");
                    requestAnimationFrame(() => carryButton.current?.focus({ preventScroll: true }));
                  }
                }}
              >
                {c.undo}
              </button>
            )}
          </div>
        )}
        {d.parent && !prior && (
          <small>
            {t(
              "请先核实上游各稿和先后顺序，再成组沿用。",
              "Verify earlier versions and their order before group reuse.",
              "請先核實上游各稿及先後順序。",
              "이전 버전과 순서를 먼저 확인하세요.",
              "前の版と順序を先に確認してください。",
            )}
          </small>
        )}
      </div>
      <RevisionDiff
        key={d.id}
        locale={locale}
        items={items}
        remaining={fieldsFor(items, prior, d.marks).changed}
        before={d.parent ? originals.get(d.parent)! : ""}
        after={originals.get(d.id)!}
        options={d.options}
        onOptions={(options) => {
          if (update(amend(sheet, { ...d, options, marks: [] }))) {
            event("select");
            remember(undefined);
          }
        }}
        renderReview={review}
      />
    </div>
  );
}
