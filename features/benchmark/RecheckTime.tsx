"use client";
import { useLayoutEffect, useEffect, useMemo, useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { useFocusAfterAction } from "./useFocusAfterAction";
import {
  singleSession,
  clockDeltas,
  readToolClock,
  timeFields,
  ToolClockError,
  type ToolClock,
} from "./recheck-time";
import {
  originalNames,
  readTimeFile,
  readToolHistory,
  summarizeToolRounds,
  type GradedRound,
} from "./recheck-time-history";
import { clockLabels } from "./recheck-time-text";
import type { ReviewPair, ReviewSource, ReviewGrades, ReviewGrade } from "./recheck-types";
import css from "./PortableReview.module.css";

const action = "analysis-action";
const sides = ["A", "B"] as const;
type Side = (typeof sides)[number];
type Labels = ReturnType<typeof clockLabels>;
type ClockSlot = { clock: ToolClock; generation: number };
const ms = (value: number | null) => (value === null ? "—" : value + " ms");

function Picker({
  side,
  c,
  has,
  clear,
  read,
  history = false,
}: {
  side: Side;
  c: Labels;
  has: boolean;
  clear: () => void;
  history?: boolean;
  read: (files: File[], active: () => boolean) => Promise<() => void>;
}) {
  const input = useRef<HTMLInputElement>(null);
  const status = useRef<HTMLDivElement>(null);
  const focus = useFocusAfterAction(status);
  const ticket = useRef(0);
  const [state, show] = useState<"idle" | "busy" | "removed" | "kept" | "match">("idle");
  const [issue, fail] = useState<ToolClockError["reason"]>();
  useLayoutEffect(
    () => () => {
      ticket.current++;
    },
    [],
  );
  async function start(files: File[]) {
    if (!files.length) return;
    const id = ++ticket.current;
    const active = () => ticket.current === id;
    show("busy");
    fail(undefined);
    try {
      const apply = await read(files, active);
      if (active()) {
        apply();
        show("match");
        focus();
      }
    } catch (e) {
      if (active()) {
        show("idle");
        fail(e instanceof ToolClockError ? e.reason : "format");
        focus();
      }
    }
  }
  const busy = state === "busy";
  return (
    <>
      <div className={css.actions}>
        <button
          className={action}
          type="button"
          data-tool-clock-open={history ? undefined : side}
          data-tool-history-open={history ? side : undefined}
          onClick={() => input.current?.click()}
        >
          {history ? c.previous : c.open} · {side}
        </button>
        <input
          type="file"
          hidden
          multiple={history}
          data-tool-clock-file={history ? undefined : side}
          data-tool-history-file={history ? side : undefined}
          ref={input}
          onChange={(e) => {
            const files = Array.from(e.currentTarget.files ?? []);
            e.currentTarget.value = "";
            void start(files);
          }}
        />
        {(busy || issue || has) && (
          <button
            className={action}
            type="button"
            data-tool-clock-clear={history ? undefined : side}
            data-tool-history-clear={history ? side : undefined}
            onClick={() => {
              ticket.current++;
              fail(undefined);
              if (!busy) clear();
              show(busy ? "kept" : "removed");
              focus();
            }}
          >
            {busy ? c.cancel : history ? c.hide : c.clear} · {side}
          </button>
        )}
      </div>
      <div
        role="status"
        aria-busy={busy}
        tabIndex={-1}
        data-tool-clock-status={history ? undefined : side}
        data-tool-history-status={history ? side : undefined}
        ref={status}
      >
        {issue ? (
          <p role="alert">
            {c.errors[issue]} {has && c.kept}
          </p>
        ) : (
          state !== "idle" && (state === "match" && history ? c.history : c[state])
        )}
      </div>
    </>
  );
}

function History({
  side,
  clock,
  source,
  grade,
  rules,
  c,
}: {
  side: Side;
  clock: ToolClock;
  source: ReviewSource;
  grade: ReviewGrade;
  rules: string;
  c: Labels;
}) {
  const [rows, show] = useState<GradedRound[]>([]);
  const matched = useMemo(() => originalNames(source) && singleSession(source), [source]);
  if (!matched) return <p className={css.note}>{c.unmapped}</p>;
  const { counts, changes } = summarizeToolRounds([
    { digest: clock.digest, request: clock.request, run: clock.run!, grade },
    ...rows,
  ]);
  return (
    <section data-tool-history={side} className={css.panel}>
      <strong>
        {c.history} · {side}
      </strong>
      <p>{c.more}</p>
      <Picker
        side={side}
        c={c}
        history
        has={!!rows.length}
        clear={() => show([])}
        read={async (files, active) => {
          const batch = await readToolHistory(source, clock, rules, files, active);
          return () => show(batch ?? []);
        }}
      />
      <div className={css.sourceGrid}>
        {(Object.keys(counts) as Array<keyof typeof counts>).map((k) => (
          <div key={k} className={css.tile}>
            {c.counts[k]}
            <strong data-tool-history-count={k}>{counts[k]}</strong>
          </div>
        ))}
      </div>
      {!!changes.length && (
        <details data-tool-history-paths="">
          <summary>{c.sequence}</summary>
          {changes.map(({ path, bad, recovered, relapsed }, index) => (
            <p key={index}>
              <bdi>{path}</bdi> · #{bad} → #{recovered} → {relapsed === null ? "—" : "#" + relapsed}
            </p>
          ))}
        </details>
      )}
    </section>
  );
}

export function RecheckTime({
  pair,
  grades,
  rules,
  comparable,
  onTimes,
}: {
  pair: ReviewPair;
  grades: ReviewGrades;
  rules: string;
  comparable: boolean;
  onTimes: (ms: Partial<Record<Side, number>>) => void;
}) {
  const c = clockLabels(useInterfaceText());
  const [slots, set] = useState<Partial<Record<Side, ClockSlot>>>({});
  const generation = useRef(0);
  const a = slots.A?.clock,
    b = slots.B?.clock;
  // Drop mismatches during render. Removing then re-opening a file cannot
  // resurrect an old attachment. The other side keeps its original reading.
  if ((a && pair.A?.digest !== a.digest) || (b && pair.B?.digest !== b.digest)) {
    set({
      A: a?.digest === pair.A?.digest ? slots.A : undefined,
      B: b?.digest === pair.B?.digest ? slots.B : undefined,
    });
  }
  const totalA = a?.ms.total,
    totalB = b?.ms.total;
  const reported = useRef("");
  useEffect(() => {
    const key = JSON.stringify([totalA, totalB]);
    if (key === reported.current) return;
    reported.current = key;
    onTimes({ ...(totalA != null ? { A: totalA } : {}), ...(totalB != null ? { B: totalB } : {}) });
  }, [totalA, totalB, onTimes]);
  const delta = a && b && pair.A && pair.B ? clockDeltas(pair.A, pair.B, a, b, comparable) : undefined;
  return (
    <details className={css.panel} data-recheck-time="">
      <summary>{c.title}</summary>
      <p>{c.hint}</p>
      <p dir="ltr">studio.client-clock.v1 · studio.tool-clock.v1</p>
      {sides.map((side) => {
        const source = pair[side],
          grade = grades[side],
          slot = slots[side],
          clock = slot?.clock;
        if (!source) return null;
        return (
          <section key={side + "-" + source.digest} data-tool-clock={side}>
            <Picker
              side={side}
              c={c}
              has={!!clock}
              clear={() => set((old) => ({ ...old, [side]: undefined }))}
              read={async (files) => {
                const next = await readToolClock(source, await readTimeFile(files[0]));
                return () => {
                  const id = ++generation.current;
                  set((old) => ({ ...old, [side]: { clock: next, generation: id } }));
                };
              }}
            />
            {clock && (
              <>
                <dl className={css.sourceGrid}>
                  {timeFields.map((field) => (
                    <div className={css.tile} key={field}>
                      <dt>{c.fields[field]}</dt>
                      <dd style={{ margin: 0 }} data-tool-ms={field}>
                        <strong>{ms(clock.ms[field])}</strong>
                      </dd>
                    </div>
                  ))}
                </dl>
                {clock.gaps && <p className={css.note}>{c.missing}</p>}
                {clock.unaligned && <p className={css.note}>{c.offset}</p>}
                {grade && clock.run ? (
                  <History
                    key={JSON.stringify([slot?.generation, rules, source.trace.calls.map((c) => c.name)])}
                    side={side}
                    source={source}
                    grade={grade}
                    rules={rules}
                    c={c}
                    clock={clock}
                  />
                ) : (
                  <p>{c.needs}</p>
                )}
              </>
            )}
          </section>
        );
      })}
      {(a || b) && <p>{c.notes}</p>}
      {a && b && (
        <p className={css.note} data-tool-delta={delta ? "segments" : "unverified"}>
          {delta ? (
            <>
              {c.observed} · B − A · {c.fields.model} {ms(delta.model)} · {c.fields.host} {ms(delta.host)}
            </>
          ) : (
            c.noDelta
          )}
        </p>
      )}
    </details>
  );
}
