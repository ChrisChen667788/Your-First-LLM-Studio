import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Binding } from "./triage-anchor";
import { checkpoint, persist, type Note } from "./triage-notes";
import { ContinuationInputs } from "./ContinuationInputs";
import { ContinuationConfig } from "./ContinuationConfig";
import { ContinuationGrid } from "./ContinuationGrid";
import { bindStudy, type Entry } from "./continuation-matrix";
import type { StudyContext, InputPair, ConfigReview } from "./continuation-types";
import { studyText } from "./continuation-text";
import css from "./Continuation.module.css";
type Props = {
  binding: Binding;
  note?: Note;
  context: StudyContext;
  active: boolean;
  line: "today" | "history";
  onSave: (note: Note) => void;
};
type Contract = Awaited<ReturnType<typeof bindStudy>>;
type Shelf = { entries: Entry[]; undo?: Entry[]; owner?: string };
export function ContinuationLab(p: Props) {
  const { context: ctx, line, note, binding } = p;
  const c = studyText(ctx.locale),
    t = c.t;
  const [pair, set] = useState<InputPair>();
  const [restored] = useState(note?.study?.pick);
  const [config, ready] = useState<ConfigReview>();
  const [label, change] = useState<"B" | "C">("B");
  const [pinned, store] = useState<{ session: string; bound: Contract }>();
  const [shelf, write] = useState<Shelf>({ entries: [] });
  const [status, say] = useState("");
  const [busy, pending] = useState(false);
  const [blind, mask] = useState(false);
  const [failed, fail] = useState(false);
  const memory = useRef<HTMLButtonElement>(null);
  const session = JSON.stringify([
    binding.version,
    label,
    ctx.turn,
    ctx.decision,
    ctx.criteria,
    ctx.intent.accepted,
    line,
    pair,
    config,
  ]);
  const bound = pinned?.session === session ? pinned.bound : undefined;
  useEffect(() => {
    if (!config?.sides[0].fingerprint || !pair) return;
    let valid = true;
    void bindStudy(binding.version, ctx, pair, config, line)
      .then((found) => {
        if (valid) {
          store({ session, bound: found });
          fail(false);
        }
      })
      .catch(() => {
        if (valid) fail(true);
      });
    return () => {
      valid = false;
    };
  }, [session, binding.version, ctx, pair, config, line]);
  const matched = note?.study && bound && note.study.design === bound.design;
  const [knownB, recordB] = useState<Contract>();
  const remember = async () => {
    if (!bound || !pair || busy || line === "today") return;
    pending(true);
    try {
      const marks = checkpoint(ctx.lines, ctx.intent);
      if (marks.uncertain) throw Error("unresolved");
      const proposal: Note = {
        ...binding,
        ...marks,
        id: note?.id ?? crypto.randomUUID(),
        edit: crypto.randomUUID(),
        demo: ctx.demo,
        turn: ctx.turn,
        step: ctx.step,
        symptom: ctx.symptom,
        next: note?.next ?? ["request"],
        closed: note?.closed,
        study: {
          decision: ctx.decision,
          criteria: ctx.criteria,
          design: bound.design,
          pick: {
            turn: pair.pick.turn,
            position: pair.pick.position,
            mode: pair.pick.mode as NonNullable<Note["study"]>["pick"]["mode"],
          },
        },
      };
      const result = await persist(note, proposal);
      if (result.status === "saved") {
        p.onSave(result.notes[0]);
        say(c.saved);
      } else say(result.status === "deleted" ? c.removed : c[result.status]);
    } catch {
      say(c.unavailable);
    } finally {
      pending(false);
    }
  };
  const returning = useRef(false);
  useLayoutEffect(() => {
    if (bound && returning.current) {
      memory.current?.focus();
      returning.current = false;
    }
  }, [bound]);
  const owner = JSON.stringify([bound?.keys, label]);
  const moves = useMemo(
    () => ({
      replace(entries: Entry[]) {
        write((previous) => ({ entries, undo: previous.entries, owner }));
      },
      undo() {
        write((previous) => (previous.undo && previous.owner === owner ? { entries: previous.undo } : previous));
      },
    }),
    [owner],
  );
  return (
    <div className={css.study} data-study-lab={line}>
      <div hidden={blind}>
        <ContinuationInputs context={ctx} onChange={set} restored={restored} />
        {pair && (
          <ContinuationConfig
            key={label}
            locale={ctx.locale}
            pair={pair}
            demo={ctx.demo}
            candidate={label}
            context={ctx}
            onChange={ready}
          />
        )}
        {failed && <p role="alert">{c.unavailable}</p>}
        {bound && pair && (
          <section className={css.box}>
            {line === "history" && (
              <>
                <small>
                  {t(
                    "仅保存定位和检查项。重新打开时需核对原件及配置。",
                    "Only positions and checks are saved. Recheck sources and setup when reopening.",
                    "僅儲存位置與檢查項，重開時請核對原件和設定。",
                    "위치와 항목만 저장합니다. 다시 열 때 원본과 설정을 확인하세요.",
                    "位置と項目のみ保存。再開時に原本と設定を確認してください。",
                  )}
                </small>
                {note?.study && (
                  <p data-study-match={String(!!matched)}>
                    {matched
                      ? t(
                          "输入与上次设计一致",
                          "Inputs match the saved design",
                          "輸入與上次設計一致",
                          "저장한 입력과 일치",
                          "保存した入力と一致",
                        )
                      : c.stale}
                  </p>
                )}
              </>
            )}
            <div className={css.row}>
              {line === "history" && (
                <button
                  type="button"
                  data-study-save=""
                  className="cc-button"
                  disabled={busy}
                  onClick={() => void remember()}
                >
                  {c.keep}
                </button>
              )}
              <button
                type="button"
                className="cc-button"
                ref={memory}
                data-study-switch=""
                onClick={() => {
                  if (label === "B") recordB(bound);
                  change(label === "B" ? "C" : "B");
                  ready(undefined);
                  say("");
                  returning.current = true;
                }}
              >
                {label === "B" ? c.reuse : c.priorB}
              </button>
            </div>
            <div role="status" data-study-status="">
              {status}
            </div>
          </section>
        )}
      </div>
      {pair && config && bound && (
        <ContinuationGrid
          key={JSON.stringify([bound.keys, config.level, label])}
          active={p.active}
          pair={pair}
          config={config}
          context={ctx}
          candidate={label}
          keys={bound.keys}
          old={knownB?.design === bound.design && label === "C" ? knownB.keys : undefined}
          shelf={shelf.owner === owner ? shelf : { entries: shelf.entries }}
          replace={moves.replace}
          undo={moves.undo}
          onBlind={mask}
        />
      )}
    </div>
  );
}
