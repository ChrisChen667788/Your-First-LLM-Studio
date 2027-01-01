"use client";
import { useLayoutEffect, useRef, useState } from "react";
import type { BasisWords } from "./basis-copy";
import type { Evidence, Inquiry, Focus } from "./basis-verdict";
import { analyze, blankSide, inAnswer, versions, sides } from "./basis-verdict";
import type { AnswerPair, Side, Target } from "./basis-types";
import { recordBasis, type Note, type ActiveCheck } from "./basis-record";
import BasisInput from "./BasisInput";
import BasisSource from "./BasisSource";
import BasisMedia from "./BasisMedia";
import BasisTime from "./BasisTime";
import type { Check } from "./adoption-types";
import { basisWords } from "./basis-copy";
import ui from "./BasisDesk.module.css";
import css from "./Continuation.module.css";

type Props = {
  locale: string;
  focus: Focus;
  target: Target;
  previous?: Note;
  binding: string;
  sample: boolean;
  confirm: (
    n: Note,
    v: ActiveCheck | undefined,
    pin?: Check["material"],
    more?: AnswerPair,
    group?: AnswerPair,
  ) => boolean;
  pair?: AnswerPair;
  next: boolean;
  back: () => void;
  busy: boolean;
};
function summaryLabel(c: BasisWords, k: Side) {
  return k === "a" ? c.sideA : c.sideB;
}
function Compare({ q, c }: { q: Inquiry; c: BasisWords }) {
  const v = analyze(q);
  const display = (x: Evidence) =>
    x.source
      ? [x.source.object, x.source.field, x.source.value, x.source.unit, x.source.qualifier]
          .filter(Boolean)
          .join(" · ")
      : "—";
  return (
    <section className={ui.work} data-basis-result={v.finding} data-status={v.finding}>
      <small>{c.result}</small>
      <h4 role="status">{c[v.finding]}</h4>
      <dl className={ui.values}>
        {sides.map((k) => (
          <div key={k}>
            <dt>
              {summaryLabel(c, k)} · {q[k].when === "unknown" ? c.base.unknown : c[q[k].when]}
            </dt>
            <dd>
              <bdi>{display(q[k])}</bdi>
              <small>
                {c.t("答复", "Reply", "答覆", "응답", "回答")} ·{" "}
                <bdi>{q[k].reply ? q.target[q[k].reply!] : "—"}</bdi>
              </small>
            </dd>
          </div>
        ))}
      </dl>
      {sides.map((k) => {
        const side = k === "a" ? v.left : v.right;
        return (
          side.gaps.length > 0 && (
            <small key={k} data-basis-gaps={k}>
              <strong>{summaryLabel(c, k)}</strong> · {side.gaps.map((v) => c[v]).join(" · ")}
            </small>
          )
        );
      })}
      {q.a.input && q.b.input && (!v.paired || !v.distinct) && <small>{c.setup}</small>}
      <span>{v.comparable ? c.limited : c.cleanup}</span>
      <b data-basis-requests={v.retry.length}>
        {c.retake} · {v.retry.length} {v.retry.map((k) => summaryLabel(c, k)).join(" + ")}
      </b>
      <small>{c.local}</small>
    </section>
  );
}
export default function BasisInquiry({
  locale,
  focus,
  target,
  previous,
  binding,
  sample,
  confirm,
  pair,
  next,
  back,
  busy,
}: Props) {
  const c = basisWords(locale),
    { t } = c;
  const [q, set] = useState<Inquiry>(() => ({
    target,
    a: { ...blankSide(), input: pair?.a },
    b: { ...blankSide(), input: pair?.b },
    equal: false,
  }));
  const [review, pick] = useState<Note["review"]>("unknown");
  const [pin, send] = useState(false),
    [material, supply] = useState<NonNullable<Check["material"]>>("table");
  const [saving, wait] = useState(false),
    [failed, warn] = useState(false),
    [replace, ack] = useState(false);
  const [changed, prompt] = useState(false);
  const [mediaEpoch, resetMedia] = useState(0);
  const lock = useRef(0);
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    heading.current?.focus();
    const ref = lock;
    return () => {
      ref.current++;
    };
  }, []);
  function invalidate() {
    ack(false);
    prompt(false);
    send(false);
    pick("unknown");
    warn(false);
  }
  function update(k: Side, patch: Partial<Evidence>) {
    invalidate();
    if ("input" in patch) resetMedia((n) => n + 1);
    set((old) => ({
      ...old,
      [k]: { ...old[k], ...patch },
      equal: false,
      ...("input" in patch ? { media: undefined } : {}),
    }));
  }
  const v = analyze(q);
  const labels = { unknown: c.unknown, answer: c.issue, changed: c.source, missing: c.lost, other: c.other };
  const aligned =
    (review === "answer" && (v.finding === "answer" || v.finding === "regression")) ||
    (review === "missing" && v.finding === "missing") ||
    (review === "changed" && (v.finding === "changed" || v.finding === "late"));
  const mayPin = aligned && !sample;
  const canContinue =
    next &&
    !pin &&
    !q.media &&
    q.a.input?.confirmed &&
    q.b.input?.confirmed &&
    q.a.input.stable &&
    q.b.input.stable &&
    !q.a.input.media.length &&
    !q.b.input.media.length;
  const incomplete =
    saving || busy || !q.a.input || !q.b.input || !q.a.source || !q.b.source || (changed && !replace);
  async function save(stash: boolean, more = false, group = false) {
    if (saving || busy) return;
    const code = ++lock.current;
    wait(true);
    try {
      const n = await recordBasis(binding, focus, q, stash ? "unknown" : review);
      if (code !== lock.current) return;
      const mismatch =
        previous &&
        (n.target !== previous.target ||
          (previous.media && n.media !== previous.media) ||
          sides.some(
            (k) =>
              (previous[k].when !== "unknown" && previous[k].when !== n[k].when) ||
              (previous[k].source && n[k].source !== previous[k].source) ||
              (previous[k].input && n[k].input !== previous[k].input),
          ));
      if (mismatch && !replace) {
        prompt(true);
        return;
      }
      const ok = confirm(
        n,
        stash
          ? undefined
          : {
              comparable:
                v.comparable &&
                ((review === "answer" && aligned) || (v.finding === "same" && review === "other")),
              risk: v.finding === "regression",
              requests: v.retry.length,
              labor: q.labor,
            },
        mayPin && pin && !stash ? material : undefined,
        more && canContinue ? { a: q.a.input!, b: q.b.input! } : undefined,
        group && q.a.input && q.b.input ? { a: q.a.input, b: q.b.input } : undefined,
      );
      if (!ok) warn(true);
    } catch {
      if (code === lock.current) warn(true);
    } finally {
      if (code === lock.current) wait(false);
    }
  }
  return (
    <fieldset
      className={ui.body}
      data-basis-inquiry=""
      disabled={saving}
      aria-busy={saving}
      aria-label={c.headline}
    >
      <div className={ui.head}>
        <h4 tabIndex={-1} data-basis-focus="" ref={heading}>
          {target.object} · {target.field}
        </h4>
        <button type="button" className="cc-link" onClick={back} disabled={saving}>
          {c.base.back}
        </button>
      </div>
      <div className={ui.meta}>
        <bdi>
          {target.previous || "—"} → {target.expected} {target.unit}
        </bdi>
        {sample && <small>{c.base.sample}</small>}
      </div>
      {previous && (
        <div className={ui.work} data-basis-previous="">
          <b>{c.saved}</b>
          {sides.map((k) => (
            <small key={k}>
              {summaryLabel(c, k)} · {c[previous[k].when]} ·{" "}
              {previous[k].needs.map((id) => c[id]).join(" · ") || "—"}
            </small>
          ))}
        </div>
      )}
      <BasisTime locale={locale} value={q.labor} onChange={(labor) => set((o) => ({ ...o, labor }))} />
      <div className={ui.pair}>
        {sides.map((k) => {
          const x = q[k],
            input = x.input;
          return (
            <section key={k} data-basis-side={k} className={ui.card}>
              <div className={ui.head}>
                <b>
                  {k.toUpperCase()} · {summaryLabel(c, k)}
                </b>
              </div>
              <label>
                {c.when}
                <select
                  data-basis-when={k}
                  value={x.when}
                  onChange={(e) => update(k, { when: e.target.value as Evidence["when"] })}
                >
                  {versions.map((u) => (
                    <option key={u} value={u}>
                      {u === "unknown" ? c.base.unknown : c[u]}
                    </option>
                  ))}
                </select>
              </label>
              <BasisInput
                locale={locale}
                side={k}
                value={input}
                onChange={(input) => update(k, { input, source: undefined, reply: undefined })}
              />
              {input && (
                <>
                  <label>
                    {c.reply}
                    <select
                      data-basis-reply={k}
                      value={x.reply ?? ""}
                      onChange={(e) =>
                        update(k, { reply: (e.target.value || undefined) as Evidence["reply"] })
                      }
                    >
                      <option value="">{c.base.unknown}</option>
                      {(["previous", "expected"] as const).map((key) => (
                        <option key={key} value={key} disabled={!inAnswer(input.answer, target[key], target)}>
                          {c[key]} · {target[key] || "—"}
                        </option>
                      ))}
                    </select>
                  </label>
                  <BasisSource
                    key={JSON.stringify([input.identity, input.confirmed, input.stable])}
                    locale={locale}
                    target={target}
                    segments={input.segments}
                    confirmed={input.confirmed}
                    side={k}
                    value={x.source}
                    onChange={(source) => update(k, { source })}
                  />
                </>
              )}
            </section>
          );
        })}
      </div>
      <BasisMedia
        key={mediaEpoch}
        locale={locale}
        left={q.a.input?.media ?? []}
        right={q.b.input?.media ?? []}
        value={q.media}
        onChange={(media) => {
          invalidate();
          set((o) => ({ ...o, media, equal: false }));
        }}
      />
      <label>
        <input
          type="checkbox"
          data-basis-equal=""
          checked={q.equal}
          onChange={(e) => {
            const equal = e.target.checked;
            invalidate();
            set((o) => ({ ...o, equal }));
          }}
        />
        {c.equal}
      </label>
      <Compare q={q} c={c} />
      <label>
        {c.review}
        <select
          data-basis-review=""
          value={review}
          onChange={(e) => {
            pick(e.target.value as Note["review"]);
            send(false);
          }}
        >
          {Object.entries(labels).map(([key, val]) => (
            <option value={key} key={key}>
              {val}
            </option>
          ))}
        </select>
      </label>
      {review !== "unknown" && review !== "other" && !aligned && (
        <small role="status">
          {t(
            "与材料判断不一致，保留分歧，暂不计入。",
            "Disagreement recorded. Excluded for now.",
            "與資料判斷有分歧，暫不計入。",
            "판단 불일치를 기록하고 제외합니다.",
            "判断の相違を残し、集計から除きます。",
          )}
        </small>
      )}
      {mayPin && (
        <div className={ui.card}>
          <strong>{c.pin}</strong>
          <label>
            {c.base.ask}
            <select
              data-basis-material=""
              value={material}
              onChange={(e) => {
                supply(e.target.value as typeof material);
                send(false);
              }}
            >
              {Object.entries(c.base.supply).map(([k, val]) => (
                <option key={k} value={k}>
                  {val}
                </option>
              ))}
            </select>
          </label>
          <label>
            <input
              type="checkbox"
              data-basis-carry=""
              checked={pin}
              onChange={(e) => send(e.target.checked)}
            />
            {c.ack}
          </label>
        </div>
      )}
      <small>{c.metadata}</small>
      {changed && (
        <label role="alert">
          <input
            type="checkbox"
            data-basis-replace=""
            checked={replace}
            onChange={(e) => ack(e.target.checked)}
          />
          {c.replace}
        </label>
      )}
      {failed && <p role="alert">{c.fail}</p>}
      <div className={css.row}>
        <button
          type="button"
          data-basis-commit=""
          className="cc-primary"
          disabled={incomplete}
          onClick={() => void save(false)}
        >
          {c.store}
        </button>
        {!pin && review !== "unknown" && (
          <button
            type="button"
            data-bi-batch=""
            className="cc-button"
            disabled={incomplete}
            onClick={() => void save(false, false, true)}
          >
            {t(
              "确认并核对整批交付",
              "Confirm and review the batch",
              "確認並核對整批交付",
              "확인 후 전체 검토",
              "確定して一括照合",
            )}
          </button>
        )}
        {canContinue && (
          <button
            type="button"
            className="cc-button"
            disabled={incomplete}
            data-basis-more=""
            onClick={() => void save(false, true)}
          >
            {t(
              "确认并用这两份答卷查本行其他字段",
              "Confirm and reuse both replies for this row",
              "確認並用這兩份答卷查本列其他欄位",
              "확인 후 두 답안으로 이 행의 다른 항목 검토",
              "確認して両回答で同じ行の別項目を照合",
            )}
          </button>
        )}
        <button
          type="button"
          data-basis-stash=""
          className="cc-button"
          disabled={saving || busy || (changed && !replace)}
          onClick={() => void save(true)}
        >
          {c.checkpoint}
        </button>
      </div>
    </fieldset>
  );
}
