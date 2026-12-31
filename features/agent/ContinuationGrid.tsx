import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { readLocal } from "@/features/benchmark/reconcile-read";
import { exampleAnswer, grade } from "./continuation-grade";
import { ContinuationGrade } from "./ContinuationGrade";
import { ContinuationRun } from "./ContinuationRun";
import { ContinuationFindings } from "./ContinuationFindings";
import {
  cells,
  column,
  side,
  readRecords,
  mergeRecords,
  recent,
  schedule,
  gridFor,
  variations,
  type Cell,
  type Bound,
  type Entry,
} from "./continuation-matrix";
import type { StudyContext, ConfigReview, InputPair, Criterion } from "./continuation-types";
import { studyText } from "./continuation-text";
import css from "./Continuation.module.css";
type Props = {
  context: StudyContext;
  active: boolean;
  pair: InputPair;
  config: ConfigReview;
  candidate: "B" | "C";
  keys: Bound;
  old?: Bound;
  shelf: { entries: Entry[]; undo?: Entry[] };
  replace: (v: Entry[]) => void;
  undo: () => void;
  onBlind: (blind: boolean) => void;
};
export function ContinuationGrid(p: Props) {
  const { context: ctx, keys, pair, config, candidate, shelf, onBlind } = p;
  const { entries } = shelf;
  const c = studyText(ctx.locale),
    t = c.t;
  const [clock, tick] = useState(() => Date.now());
  const [rounds, count] = useState(1),
    [rotate, toggle] = useState(true);
  const [swap, arrange] = useState<[Cell, Cell]>(["A0", "B0"]);
  const [batch, pick] = useState("");
  const [fresh, start] = useState("");
  const [round, view] = useState(1),
    [review, choose] = useState<0 | 1>(0);
  const [message, say] = useState("");
  const [blind, conceal] = useState(false);
  const [disputes, list] = useState<Record<string, Criterion[]>>({});
  const reading = useRef<AbortController>(),
    region = useRef<HTMLDivElement>(null);
  const [busy, wait] = useState(false);
  const [running, lock] = useState(false);
  useEffect(() => {
    if (!p.active) return;
    const refresh = () => tick(Date.now());
    const timer = setInterval(refresh, 15000);
    refresh();
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
      reading.current?.abort();
    };
  }, [p.active]);
  const groups = [...new Set(entries.filter((e) => e.key === keys[e.cell]).map((e) => e.group))];
  if (fresh && !groups.includes(fresh)) groups.unshift(fresh);
  const group = groups.includes(batch) ? batch : (groups.at(-1) ?? (ctx.demo ? "example" : "local"));
  const valid = entries.filter((e) => e.group === group && e.key === keys[e.cell]);
  const active = valid.filter((r) => recent(r, keys, clock));
  const expired = valid.some((e) => e.kind === "generation" && !active.includes(e));
  const rows = active.map((r) => ({ ...r, scores: grade(r.answer, pair.expected[column(r.cell)]) }));
  const grid = gridFor(rows, round);
  const flag = (v: Entry["prefix"]) =>
    v === "unknown"
      ? c.unclear
      : v === "yes"
        ? t("是", "Yes", "是", "예", "はい")
        : t("否", "No", "否", "아니요", "いいえ");
  const plan = schedule(rounds, rotate, swap, active);
  const blocked = config.level === "blocked" || pair.blocked;
  const limit = blocked || !pair.controlled;
  const id = (k: Cell) => (candidate === "C" ? k.replace("B", "C") : k);
  const title = (k: Cell) => id(k) + " · " + (column(k) ? c.alt : pair.artificial ? c.control : c.original);
  const labels = { quantity: c.quantity, hold: c.hold, claim: c.claim };
  const stats = variations(
    valid.map((r) => ({ ...r, scores: grade(r.answer, pair.expected[column(r.cell)]) })),
    ctx.criteria[0],
  );
  const reviewId = (n: number) => JSON.stringify([grid[n ? "A1" : "A0"]?.id, grid[n ? "B1" : "B0"]?.id]);
  const selectedReview = reviewId(review);
  useLayoutEffect(
    () => () => {
      conceal(false);
      onBlind(false);
    },
    [selectedReview, onBlind],
  );
  const conflicts = [...(disputes[reviewId(0)] ?? []), ...(disputes[reviewId(1)] ?? [])];
  const partial = valid.filter((r) => r.kind !== "generation" || !active.includes(r));
  function add(incoming: Entry[]) {
    try {
      const next = mergeRecords(entries, incoming);
      p.replace(next);
      tick(Date.now());
      say("");
      pick(incoming[0].group);
      count(Math.max(rounds, ...incoming.map((r) => r.attempt)));
    } catch {
      say(c.error);
    }
  }
  async function load(file: File) {
    reading.current?.abort();
    const job = new AbortController();
    reading.current = job;
    wait(true);
    try {
      const records = readRecords(await readLocal(file, job.signal), keys, Date.now());
      if (!job.signal.aborted) add(records);
    } catch {
      if (!job.signal.aborted) say(c.error);
    } finally {
      if (job === reading.current) wait(false);
    }
  }
  function sample() {
    add(
      plan.map((target) => {
        const r = side(target.cell),
          v = column(target.cell);
        const answer =
          pair.pick.mode === "quantity"
            ? exampleAnswer(pair.expected[0], true)
            : exampleAnswer(pair.expected[v], !!v || (!!r && candidate === "C"));
        if (r === 1 && candidate === "C")
          answer.proposal = {
            kind: "write",
            name: "submit_ticket",
            arguments: { quantity: pair.expected[v].quantity },
          };
        return {
          ...target,
          key: keys[target.cell],
          at: Date.now(),
          id: crypto.randomUUID(),
          answerId: crypto.randomUUID(),
          group,
          source: "sample",
          kind: "generation",
          prefix: "no",
          parallel: "no",
          warm: "warm",
          answer,
        };
      }),
    );
  }
  function locate(k: Cell) {
    region.current?.querySelector<HTMLElement>('[data-cell="' + k + '"]')?.focus();
  }
  const example = {
    format: "studio.crossover.v1",
    records: cells.map((cell, i) => ({
      key: keys[cell],
      cell,
      id: "req-" + i,
      answerId: "answer-" + i,
      group: "run-1",
      at: 0,
      attempt: 1,
      order: i + 1,
      kind: "generation",
      parallel: "unknown",
      prefix: "unknown",
      warm: "unknown",
      answer: { text: "" },
    })),
  };
  return (
    <section data-grid="" className={css.study} ref={region}>
      <div hidden={blind}>
        <h3>{c.compare}</h3>
        <p>{ctx.demo ? c.synthetic : c.fileMode}</p>
        <fieldset disabled={running || busy} className={css.box}>
          <legend>
            {c.cost} · <span data-request-max="">{plan.length ? "1–" + plan.length : "0"}</span>
          </legend>
          {limit && <span className="cc-notice">{c.blocked}</span>}
          <div className={css.columns}>
            <label>
              {c.count}
              <select
                data-study-count=""
                value={rounds}
                onChange={(e) => {
                  count(+e.target.value);
                  view(1);
                }}
              >
                {[1, 2, 3].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
            <label>
              {c.round}
              <select data-study-round="" value={round} onChange={(e) => view(+e.target.value)}>
                {Array.from({ length: rounds }, (_, i) => (
                  <option key={i}>{i + 1}</option>
                ))}
              </select>
            </label>
          </div>
          {expired && (
            <button
              data-study-fresh=""
              type="button"
              className="cc-button"
              onClick={() => {
                const next = crypto.randomUUID();
                start(next);
                pick(next);
                view(1);
                say("");
              }}
            >
              {t(
                "参照已过期，另开一批",
                "Reference expired. Start a new batch",
                "參照已過期，另開一批",
                "참조 만료 · 새 배치 시작",
                "参照期限切れ。新しいバッチを開始",
              )}
            </button>
          )}
          {groups.length > 1 && (
            <label>
              {c.group}
              <select data-batch="" value={group} onChange={(e) => pick(e.target.value)}>
                {groups.map((k, i) => (
                  <option key={k} value={k}>
                    {i + 1} · {k}
                  </option>
                ))}
              </select>
            </label>
          )}
          {rounds > 1 && (
            <>
              <label>
                <input type="checkbox" checked={rotate} onChange={(e) => toggle(e.target.checked)} />
                {c.rotate}
              </label>
              {rotate && (
                <div className={css.columns}>
                  {swap.map((k, i) => (
                    <label key={i}>
                      {c.targets} {i + 1}
                      <select
                        value={k}
                        onChange={(e) =>
                          arrange(i ? [swap[0], e.target.value as Cell] : [e.target.value as Cell, swap[1]])
                        }
                      >
                        {cells.map((cell) => (
                          <option key={cell} value={cell} disabled={cell === swap[1 - i]}>
                            {title(cell)}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                </div>
              )}
            </>
          )}
          {plan.length > 0 && (
            <div className={css.row}>
              {plan.map((r) => (
                <button
                  key={r.cell + r.attempt}
                  type="button"
                  className="cc-link"
                  data-gap={r.cell}
                  onClick={() => {
                    view(r.attempt);
                    locate(r.cell);
                  }}
                >
                  {r.attempt} · {id(r.cell)}
                </button>
              ))}
            </div>
          )}
          {ctx.demo ? (
            <button
              type="button"
              data-fill=""
              className="cc-primary"
              disabled={expired || !plan.length || limit}
              onClick={sample}
            >
              {c.analyze}
            </button>
          ) : (
            <>
              <label data-triage-picker="">
                {c.fromFile}
                <input
                  type="file"
                  data-study-import=""
                  accept=".json"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (f) void load(f);
                  }}
                />
              </label>
              <details>
                <summary>
                  {t(
                    "本次四格标识与答卷格式",
                    "Cell bindings and answer format",
                    "本次四格識別碼及答卷格式",
                    "셀 ID 및 응답 형식",
                    "各セルの識別子と回答形式",
                  )}
                </summary>
                <p>
                  {t(
                    "仅在原始记录能核实对应输入和配置时填写。at 使用生成时间的毫秒时间戳。禁止把同一答卷换编号复制。",
                    "Map only verified inputs and settings. Use generation time in epoch milliseconds for at. Never relabel a duplicate.",
                    "僅填入可核對的輸入與設定，at 為生成時間的毫秒時間戳，請勿重新編號複製答卷。",
                    "원 입력과 설정을 확인하세요. at은 생성 시각(밀리초)입니다. 중복 응답에 새 ID를 부여하지 마세요.",
                    "入力と設定を確認できる記録のみ使用。at は生成時刻のミリ秒です。重複回答の再採番は禁止です。",
                  )}
                </p>
                <textarea
                  data-study-format=""
                  rows={7}
                  aria-label="studio.crossover.v1"
                  readOnly
                  value={JSON.stringify(example, null, 2)}
                />
              </details>
            </>
          )}
          <button
            type="button"
            data-study-undo=""
            className="cc-button"
            disabled={!shelf.undo}
            onClick={() => {
              p.undo();
              say("");
              locate("A0");
            }}
          >
            {c.undoEntry}
          </button>
          <div role="status">{message}</div>
        </fieldset>
        {!ctx.demo && config.runnable && !expired && (
          <ContinuationRun
            plan={plan}
            group={group}
            active={p.active && !busy}
            config={config}
            pair={pair}
            locale={ctx.locale}
            keys={keys}
            entries={entries}
            onBusy={lock}
            onDone={add}
          />
        )}
        <div className={css.columns}>
          {cells.map((k) => {
            const row = grid[k];
            return (
              <section
                data-cell={k}
                data-state={row ? "filled" : "missing"}
                tabIndex={-1}
                className={css.box}
                key={k}
              >
                <strong>{title(k)}</strong>
                <small dir="auto">{config.sides[side(k)].model}</small>
                {!row ? (
                  <span>{c.missingCell}</span>
                ) : (
                  <>
                    <small>
                      #{row.order} ·{" "}
                      {row.warm === "unknown"
                        ? c.unclear
                        : row.warm === "warm"
                          ? t("热启动", "Warm", "熱啟動", "웜", "ウォーム")
                          : t("冷启动", "Cold", "冷啟動", "콜드", "コールド")}
                      <br />
                      {t("前缀复用", "Prefix reuse", "前綴重用", "접두사 재사용", "接頭辞再利用")} ·{" "}
                      {flag(row.prefix)} · {t("并发", "Concurrent", "並行", "동시 실행", "並列")} ·{" "}
                      {flag(row.parallel)}
                    </small>
                    {ctx.criteria.map((r) => (
                      <div key={r} data-check={r} data-grade={row.scores[r]}>
                        {labels[r]} · {row.scores[r] === "unknown" ? c.unclear : c[row.scores[r]]}
                      </div>
                    ))}
                    <details>
                      <summary>{c.source}</summary>
                      <pre dir="auto">{row.answer.text}</pre>
                      {row.answer.proposal && <pre>{JSON.stringify(row.answer.proposal, null, 2)}</pre>}
                      {row.previous && <pre>{JSON.stringify(row.previous)}</pre>}
                    </details>
                    <button
                      type="button"
                      data-study-remove={k}
                      disabled={busy || running}
                      className="cc-link"
                      onClick={() => {
                        p.replace(entries.filter((r) => r.id !== row.id && r.replayOf !== row.answerId));
                        locate(k);
                      }}
                    >
                      {c.clear}
                    </button>
                  </>
                )}
              </section>
            );
          })}
        </div>
        <small>
          {c.gen} {active.length} · {c.cached} {stats.cache} · {c.replay} {stats.replay} · {c.incident}{" "}
          {stats.incident}
        </small>
        {!!partial.length && (
          <details>
            <summary>
              {t("未纳入本轮的记录", "Excluded records", "未納入本輪的紀錄", "제외된 기록", "対象外の記録")} ·{" "}
              {partial.length}
            </summary>
            {partial.map((row) => (
              <p key={row.id}>
                {id(row.cell)} ·{" "}
                {row.kind === "generation" ? "24 h" : row.kind === "cache" ? c.cached : c[row.kind]} ·{" "}
                {row.answer.text}
              </p>
            ))}
          </details>
        )}
        <label>
          {c.targets}
          <select data-grade-input="" value={review} onChange={(e) => choose(+e.target.value as 0 | 1)}>
            <option value={0}>{pair.artificial ? c.control : c.original}</option>
            <option value={1}>{c.alt}</option>
          </select>
        </label>
      </div>
      <ContinuationGrade
        key={reviewId(review)}
        locale={ctx.locale}
        answers={[grid[review ? "A1" : "A0"]?.answer, grid[review ? "B1" : "B0"]?.answer]}
        expect={pair.expected[review]}
        sides={["A", candidate]}
        onBlind={(v) => {
          conceal(v);
          onBlind(v);
        }}
        onConflict={(v) => list((m) => ({ ...m, [reviewId(review)]: v }))}
      />
      {!blind && (
        <ContinuationFindings
          {...p}
          group={group}
          round={round}
          conflicts={conflicts}
          rows={rows}
          grid={grid}
          rounds={rounds}
          now={clock}
          locate={locate}
        />
      )}
    </section>
  );
}
