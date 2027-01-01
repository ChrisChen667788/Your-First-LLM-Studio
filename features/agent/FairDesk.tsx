"use client";
import { useCallback, useEffect, useMemo, useRef, useState, useLayoutEffect } from "react";
import { deferredPanel } from "./continuation-panel";
import { type Options, delivery, complete, modelOf, turnOf, titleConflict, sameReply } from "./excerpt-scope";

import { type BlindDigest, type EffortDigest, type FairSide, type FairSides } from "./fair-workflow";
import {
  type Pair,
  type Grant,
  type Mode,
  investigate,
  both,
  suggest,
  reselect,
  without,
  share,
} from "./fair-compare";
import { type Selection, type Pilot, bridge, originalScope } from "./fair-bridge";
import { fairWords, type Words } from "./fair-copy";
import { Binder, Review } from "./FairSource";
import css from "./LocateDesk.module.css";
import ui from "./FairDesk.module.css";

import type { FactDigest, FactRules } from "./resolve-contract";
import type { Signals } from "./resolve-work";
import { originalFile } from "./fair-source";
const { Panel: Guide } = deferredPanel(() => import("./ResolveDesk"));
const { Panel: Blind } = deferredPanel(() => import("./BlindPairDesk"));
const { Panel: Effort } = deferredPanel(() => import("./EffortPairDesk"));
const { Panel: Choice } = deferredPanel(() => import("./ChoicePairDesk"));

type GuideLink = {
  update: (s: Signals) => void;
  modal: (active: boolean) => void;
  identified: () => void;
  seen: boolean;
  start: () => void;
};
function Workflow({
  w,
  pilot,
  update,
  modal,
  identified,
  seen,
  start,
}: { w: Words; pilot: Pilot } & GuideLink) {
  const { context, answers, models } = pilot;
  const { t } = w,
    locale = w.w.locale;
  const [stage, open] = useState<"blind" | "effort" | "choice">();
  const [visited, mount] = useState({ blind: false, effort: false, choice: false });
  const [first, accept] = useState<BlindDigest>();
  const [last, store] = useState<EffortDigest>();
  const blind = first?.token === context.token ? first : undefined;
  const effort = last?.token === context.token ? last : undefined;
  const done = useCallback((d: BlindDigest | undefined) => {
    accept(d);
    store(undefined);
  }, []);
  const [choice, status] = useState<string>();
  useEffect(() => {
    update({ token: context.token, blind, effort, choice });
  }, [update, context.token, blind, effort, choice]);
  const labels = {
    blind: t("匿名复判", "Blind review", "匿名複判", "블라인드 검토", "匿名再判定"),
    effort: t("交付成本", "Delivery cost", "交付成本", "제출 비용", "提出コスト"),
    choice: t("换模决策", "Model decision", "換模決策", "모델 결정", "モデルの判断"),
  };
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    if (stage) heading.current?.focus();
  }, [stage]);
  return (
    <section className={css.stack} data-fi-workflow="">
      <div className={ui.choices}>
        {(["blind", "effort", "choice"] as const).map((s, i) => (
          <button
            key={s}
            type="button"
            className="cc-button"
            data-fi-tab={s}
            aria-expanded={stage === s}
            aria-pressed={stage === s}
            onClick={() => {
              mount({ ...visited, [s]: true });
              open(stage === s ? undefined : s);
            }}
          >
            {i + 1} · {labels[s]}
          </button>
        ))}
      </div>
      {stage && (
        <h4 ref={heading} tabIndex={-1}>
          {labels[stage]}
        </h4>
      )}
      {visited.blind && (
        <div hidden={stage !== "blind"}>
          <Blind
            key={context.token}
            locale={locale}
            context={context}
            answers={answers}
            models={models}
            onResult={done}
            onModal={modal}
            recognized={seen}
            onIdentify={identified}
          />
        </div>
      )}
      {visited.effort && (
        <div hidden={stage !== "effort"}>
          <Effort
            key={context.token + JSON.stringify(blind)}
            locale={locale}
            context={context}
            blind={blind}
            onResult={store}
          />
        </div>
      )}
      {visited.choice && (
        <div hidden={stage !== "choice"}>
          <button type="button" className="cc-button" data-rs-choice="" onClick={start}>
            {t("补这一步", "Resolve next gap", "補這一步", "빠진 항목 확인", "不足分を確認")}
          </button>
          <Choice onStatus={status} locale={locale} context={context} blind={blind} effort={effort} />
        </div>
      )}
    </section>
  );
}
type Props = {
  locale: string;
  selection: Selection;
  options: Options;
  sample: boolean;
  fact?: FactDigest;
  rules?: FactRules;
  close: () => void;
};
const pulse = "studio.fair.withdraw.v1";
// A closed panel must not confer a second blind trial on already revealed sources.
// Weak keys retain neither an answer, a filename nor a cross-session identifier.
const revealed = new WeakSet<object>();
export default function FairDesk({ locale, selection, options, sample, fact, rules, close }: Props) {
  const w = useMemo(() => fairWords(locale), [locale]),
    { t, c } = w;
  const [guide, showGuide] = useState(false),
    [signals, signal] = useState<Signals>(),
    [modal, setModal] = useState(false),
    [seen, mark] = useState(() => both.some((k) => revealed.has(selection[k].selection.source)));
  const [files, countFile] = useState(0),
    [extensions, grant] = useState(0),
    [review, showReview] = useState(0);
  const [undo, remember] = useState<{ side: FairSide; prior: Grant }>();
  const trigger = useRef<HTMLButtonElement>(null);
  const start = () => {
    showGuide(true);
    showReview((x) => x + 1);
  };
  const [mode, choose] = useState<Mode>("first"),
    [cap, limit] = useState("2");
  const n = Number(cap);
  const valid = mode !== "equal" || /^(?:[1-9]|[1-9][0-9]|1[0-9]{2}|2[0-4][0-9]|25[0-6])$/.test(cap);
  const [base, set] = useState<Pair>({}),
    [alternative, select] = useState<FairSides<number>>();
  const [pending, preview] = useState<FairSides<number>>(),
    [picker, edit] = useState<FairSide>();
  const [notice, say] = useState(""),
    [exporting, show] = useState(false);
  const [revision, renew] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null),
    actions = useRef<Partial<Record<FairSide, HTMLButtonElement | null>>>({});
  const [focus, go] = useState<{ side?: FairSide }>({});
  useLayoutEffect(() => {
    if (!picker) ((focus.side && actions.current[focus.side]) || heading.current)?.focus();
  }, [focus, picker]);
  const pair = useMemo(() => (alternative ? reselect(base, alternative) : base), [base, alternative]);
  const a = selection.a.selection,
    b = selection.b.selection;
  const assess = useCallback(
    (chosen: Pair) => {
      const original = (k: FairSide) => chosen[k]?.index === base[k]?.index;
      const partialSides = both.filter((k) => {
        const g = chosen[k],
          phase = selection[k].selection.phase;
        const r = g && g.rows[g.index];
        const p = selection[k].selection;
        return (
          original(k) &&
          (!complete(p) ||
            !p.adopted ||
            (mode !== "delivery" && turnOf(p).status === "edited") ||
            phase === "unknown" ||
            (r?.ordinal !== undefined && (phase === "first") !== (r.ordinal === 1)))
        );
      });
      const guard = {
        sample,
        task:
          options.sameTask &&
          options.relation !== "unknown" &&
          !titleConflict(a) &&
          !titleConflict(b) &&
          !!modelOf(a) &&
          !!modelOf(b),
        identical: sameReply(a, b) || options.relation === "copies" || modelOf(a) === modelOf(b),
        partial: partialSides.length > 0,
      };
      return { ...investigate(chosen, mode, n, guard), partialSides };
    },
    [a, b, base, selection, options, mode, n, sample],
  );
  const report = useMemo(() => assess(pair), [assess, pair]);
  const initial = useMemo(() => assess(base), [assess, base]);
  const candidates = useMemo(() => suggest(base, mode, n), [base, mode, n]);
  const [ready, offer] = useState<{ report: typeof report; fact?: FactDigest; pilot: Pilot }>();
  const payload = valid && ready?.report === report && ready.fact === fact ? ready.pilot : undefined;
  const content = share(report, mode);
  const change = useCallback(
    (side: FairSide, g?: Grant) => {
      remember(undefined);
      signal(undefined);
      if (g) grant((n) => n + 1);
      else showGuide(false);
      set((old) => (g ? { ...old, [side]: g } : without(old, side)));
      select(undefined);
      preview(undefined);
      edit(undefined);
      renew((x) => x + 1);
      offer(undefined);
      show(false);
      say(g ? "" : w.removed);
      go({ side });
    },
    [w.removed],
  );
  const channel = useMemo(() => JSON.stringify(originalScope(selection)), [selection]);
  useEffect(() => {
    if (sample) return;
    function receive(e: StorageEvent) {
      if (e.key !== pulse || !e.newValue) return;
      for (const side of both)
        if (e.newValue === JSON.stringify([side, selection[side].selection.source.hash])) change(side);
    }
    window.addEventListener("storage", receive);
    return () => window.removeEventListener("storage", receive);
  }, [change, selection, sample, channel]);
  function drop(side: FairSide) {
    change(side);
    if (!sample)
      try {
        localStorage.setItem(pulse, JSON.stringify([side, selection[side].selection.source.hash]));
        localStorage.removeItem(pulse);
      } catch {
        say(c.bad);
      }
  }
  useEffect(() => {
    let live = true;
    if (valid)
      void bridge(selection, base, pair, report, mode, sample, options.issue, options.clues, fact, rules)
        .then((pilot) => {
          if (live) offer({ report, pilot, fact });
        })
        .catch(() => {
          if (live) say(c.bad);
        });
    return () => {
      live = false;
    };
  }, [selection, base, pair, report, mode, sample, options, valid, c.bad, fact, rules]);
  const d = report.delta;
  const pendingPair = pending ? reselect(base, pending) : undefined;
  const reference = (g: Grant, k: FairSide) => {
    const r = g.rows[g.index];
    return (
      <div key={k} className={ui.piece} dir="auto">
        <strong>
          {c.f.base[k]} · #{r.ordinal ?? "?"}
        </strong>
        <div>{g.index === base[k]?.index ? delivery(selection[k].selection) : r.answer || c.missing}</div>
      </div>
    );
  };
  return (
    <section className={ui.surface} data-fi-desk="">
      <div className={css.line}>
        <h4 data-fi-heading="" tabIndex={-1} ref={heading}>
          {w.open}
        </h4>
        <button type="button" className="cc-link" data-fi-close="" onClick={close}>
          {w.back}
        </button>
      </div>
      {sample && <small>{c.f.demoNote}</small>}
      <small>
        {w.lead} {w.w.noRun}
      </small>
      <div hidden={!!picker || modal}>
        <button
          type="button"
          className="cc-button"
          data-rs-open=""
          ref={trigger}
          aria-expanded={guide}
          onClick={() => (guide ? showGuide(false) : start())}
        >
          {t("补这一步", "Resolve next gap", "補這一步", "빠진 항목 확인", "不足分を確認")}
        </button>
        {guide && (
          <Guide
            locale={locale}
            mode={mode}
            context={payload?.context}
            report={report}
            pair={pair}
            signals={signals}
            fact={fact}
            suggested={!!candidates.length && !alternative}
            own={{ a: !!originalFile(a), b: !!originalFile(b) }}
            files={files}
            grants={extensions}
            review={review}
            suspended={!!picker || modal}
            close={() => {
              showGuide(false);
              trigger.current?.focus();
            }}
          />
        )}
      </div>
      {picker && (
        <Binder
          key={picker}
          onRead={() => countFile((n) => n + 1)}
          w={w}
          side={picker}
          p={selection[picker].selection}
          apply={(g) => change(picker, g)}
          cancel={() => {
            edit(undefined);
            go({ side: picker });
          }}
        />
      )}
      <div hidden={!!picker} className={css.stack}>
        <div className={ui.choices}>
          {(["first", "equal", "delivery"] as const).map((k) => (
            <button
              type="button"
              className="cc-button"
              data-fi-mode={k}
              key={k}
              aria-pressed={mode === k}
              onClick={() => {
                choose(k);
                select(undefined);
                preview(undefined);
                show(false);
              }}
            >
              {w.mode[k]}
            </button>
          ))}
        </div>
        {mode === "equal" && (
          <label>
            {t(
              "每侧最多尝试次数",
              "Attempt limit per side",
              "每側嘗試上限",
              "각 측 시도 한도",
              "各側の試行上限",
            )}{" "}
            · 1–256
            <input
              data-fi-limit=""
              inputMode="numeric"
              maxLength={3}
              aria-invalid={!valid}
              value={cap}
              onChange={(e) => {
                limit(e.target.value);
                select(undefined);
                preview(undefined);
                show(false);
              }}
            />
          </label>
        )}
        {!valid && <strong role="alert">{w.invalid}</strong>}
        {notice && <small role="status">{notice}</small>}
        {undo && (
          <button
            className="cc-link"
            type="button"
            data-fi-undo=""
            onClick={() => {
              set({ ...base, [undo.side]: undo.prior });
              remember(undefined);
              select(undefined);
              preview(undefined);
              show(false);
              offer(undefined);
            }}
          >
            {t("撤销上次核实", "Undo last check", "復原上次核對", "마지막 확인 취소", "直前の確認を戻す")}
          </button>
        )}
        <div className={ui.grid}>
          {both.map((k) => {
            const g = pair[k],
              p = selection[k].selection;
            return (
              <article key={k} data-fi-side={k} className={ui.card} data-ready={!!g}>
                <div className={css.line}>
                  <h5>{c.f.base[k]}</h5>
                  <small>
                    {w.w.kinds[turnOf(p).kind]} · #{turnOf(p).task}/{turnOf(p).attempt}
                    {g && g.index !== base[k]?.index ? " → #" + (g.rows[g.index].ordinal ?? "?") : ""}
                  </small>
                </div>
                <div className={css.line}>
                  <button
                    type="button"
                    className="cc-button"
                    ref={(el) => {
                      actions.current[k] = el;
                    }}
                    data-fi-bind={k}
                    onClick={() => {
                      edit(k);
                      say("");
                      show(false);
                    }}
                  >
                    {g ? w.w.change : w.bind}
                  </button>
                  {g && (
                    <button type="button" className="cc-link" data-fi-drop={k} onClick={() => drop(k)}>
                      {w.w.remove}
                    </button>
                  )}
                </div>
                {!g ? (
                  <small>{w.gates.input}</small>
                ) : (
                  <>
                    {!alternative && (
                      <details className={css.panel} data-fi-check={k}>
                        <summary>
                          {w.method[g.method]} · {w.w.change}
                        </summary>
                        <label>
                          {t("选稿方式", "Selection rule", "選稿方式", "선택 방식", "選択方法")}
                          <select
                            data-fi-rule={k}
                            value={g.method}
                            onChange={(e) => {
                              remember({ side: k, prior: g });
                              set({ ...base, [k]: { ...g, method: e.target.value as Grant["method"] } });
                              preview(undefined);
                              show(false);
                            }}
                          >
                            {(Object.keys(w.method) as Grant["method"][]).map((id) => (
                              <option key={id} value={id}>
                                {w.method[id]}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label>
                          <input
                            data-fi-account={k}
                            type="checkbox"
                            checked={g.complete}
                            onChange={(e) => {
                              remember({ side: k, prior: g });
                              set({ ...base, [k]: { ...g, complete: e.target.checked } });
                              preview(undefined);
                              show(false);
                            }}
                          />{" "}
                          {t(
                            "已核实全部尝试，包括失败",
                            "All attempts accounted for, including failures",
                            "已核實所有嘗試，包含失敗",
                            "실패를 포함한 전체 시도 확인",
                            "失敗を含む全試行を確認",
                          )}
                        </label>
                      </details>
                    )}
                    <Review
                      reply={g.index === base[k]?.index ? delivery(p) : g.rows[g.index].answer}
                      key={String(g.index) + ":" + String(g === base[k]) + ":" + String(revision)}
                      g={g}
                      w={w}
                      change={(next) => {
                        const prior = base[k]!;
                        remember(undefined);
                        set({ ...base, [k]: { ...prior, rows: next.rows } });
                        preview(undefined);
                        show(false);
                        say("");
                        offer(undefined);
                      }}
                    />
                    {alternative && reference(g, k)}
                  </>
                )}
              </article>
            );
          })}
        </div>
        {valid && (
          <>
            <section className={css.highlight}>
              <div className={css.line}>
                <strong role="status" data-fi-verdict={report.comparability}>
                  {w.verdict[report.comparability]}
                </strong>
                <small>
                  {report.level ? w.stages[report.level] : c.unknown} · {w.mode[mode]}
                </small>
              </div>
              {d && (
                <div className={css.stack} data-fi-diff="">
                  <small>
                    {t("仅原侧", "Original only", "僅原側", "기존만", "元のみ")} {d.removed} ·{" "}
                    {t("仅新侧", "Candidate only", "僅新側", "후보만", "候補のみ")} {d.added} · {w.position}{" "}
                    {d.moves.length}
                    {d.lines ? " · " + t("换行差异", "Line breaks", "換行差異", "줄바꿈 차이", "改行差") : ""}
                  </small>
                  {d.moves.length > 0 && (
                    <small>{d.moves.map((m) => "#" + (m.from + 1) + " → #" + (m.to + 1)).join(" · ")}</small>
                  )}
                  {report.budgets && report.budgets.altered.length > 0 && (
                    <strong>{report.budgets.altered.map((k) => w.budget[k]).join(" · ")}</strong>
                  )}
                </div>
              )}
              {report.reasons.length > 0 && (
                <ul>
                  {report.reasons.map((k) => (
                    <li data-fi-need={k} key={k}>
                      {w.gates[k]}
                    </li>
                  ))}
                </ul>
              )}
            </section>
            {!!base.a && !!base.b && mode !== "delivery" && (
              <div className={css.stack}>
                <div className={css.line}>
                  <strong>
                    {w.suggested} · {candidates.length}
                  </strong>
                  {alternative && (
                    <button
                      type="button"
                      className="cc-button"
                      data-fi-restore=""
                      onClick={() => {
                        select(undefined);
                        preview(undefined);
                        show(false);
                        go({});
                      }}
                    >
                      {w.current} · {w.verdict[initial.comparability]}
                    </button>
                  )}
                </div>
                {payload?.context.factsChanged && (
                  <p data-fi-scope="" role="status">
                    {t(
                      "已切换尝试，原来的要求核对结果只适用于原答卷。请先返回原配对。",
                      "You switched attempts. Return to the original pair to use its rule checks.",
                      "已切換嘗試，原先的要求核對結果只適用於原答卷。請先回到原配對。",
                      "다른 시도의 답변입니다. 요건 확인 결과는 원래 답변 쌍에만 적용됩니다. 원래 쌍으로 돌아가세요.",
                      "別の試行に切り替えました。条件の確認結果を使うには元の回答ペアに戻ってください。",
                    )}
                  </p>
                )}
                {candidates.length > 0 && (
                  <label>
                    {t(
                      "预览，不改变原答",
                      "Preview without replacing replies",
                      "預覽並保留原答",
                      "원본 유지하고 미리 보기",
                      "元の回答を保持して確認",
                    )}
                    <select
                      data-fi-suggest=""
                      value={
                        pending ? candidates.findIndex((p) => p.a === pending.a && p.b === pending.b) : -1
                      }
                      onChange={(e) => {
                        const x = candidates[Number(e.target.value)];
                        preview(x ? { a: x.a, b: x.b } : undefined);
                      }}
                    >
                      <option value={-1}>{w.w.choose}</option>
                      {candidates.map((item, i) => (
                        <option key={i} value={i}>
                          A #{base.a?.rows[item.a].ordinal} · B #{base.b?.rows[item.b].ordinal} ·{" "}
                          {w.metrics.branches} {base.a?.rows[item.a].branch}/{base.b?.rows[item.b].branch} ·{" "}
                          {w.stages[item.level]}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {pendingPair && (
                  <div className={css.panel} data-fi-preview="">
                    {both.map((k) => reference(pendingPair[k]!, k))}
                    <small>
                      {w.current} · {w.verdict[initial.comparability]} →{" "}
                      {w.verdict[assess(pendingPair).comparability]}
                    </small>
                    <div className={css.line}>
                      <button className="cc-link" type="button" onClick={() => preview(undefined)}>
                        {w.w.cancel}
                      </button>
                      <button
                        className="cc-primary"
                        type="button"
                        data-fi-use=""
                        onClick={() => {
                          select(pending);
                          preview(undefined);
                          show(false);
                          go({});
                        }}
                      >
                        {t(
                          "授权这对答卷用于本次复查",
                          "Authorize this pair for review",
                          "授權這對答卷供本次複查",
                          "이 답변 쌍 검토 허용",
                          "この回答の組を今回の確認に許可",
                        )}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
            <div className={css.line}>
              <button
                type="button"
                className="cc-link"
                data-fi-share=""
                aria-expanded={exporting}
                onClick={() => show(!exporting)}
              >
                {w.w.share}
              </button>
            </div>
            {exporting && (
              <div className={css.stack}>
                <pre className={ui.piece} data-fi-json="">
                  {content}
                </pre>
                <a
                  className="cc-link"
                  data-fi-download=""
                  download="fair-check.json"
                  href={"data:application/json;charset=utf-8," + encodeURIComponent(content)}
                >
                  {w.w.share}
                </a>
              </div>
            )}
            {payload && (
              <Workflow
                key={revision}
                w={w}
                pilot={payload}
                modal={setModal}
                seen={seen}
                identified={() => {
                  for (const k of both) revealed.add(selection[k].selection.source);
                  mark(true);
                }}
                start={start}
                update={signal}
              />
            )}
          </>
        )}
      </div>
    </section>
  );
}
