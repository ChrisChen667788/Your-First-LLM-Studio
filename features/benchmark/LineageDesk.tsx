"use client";
import {
  useLayoutEffect,
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useMemo,
  type ReactNode,
} from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { useFocusAfterAction } from "./useFocusAfterAction";
import { sides, readReviewFile, type Inputs, type Loaded, type Side } from "./recheck-review";
import { saveLocal } from "./PortableQueue";
import { defaults, loadPreferences, type Choice, type Preferences } from "./lineage-files";
import {
  reviewLineage,
  compareExecution,
  shareLineage,
  observe,
  type Observation,
  type Report,
} from "./lineage-review";
import { LineageSide } from "./LineageSide";
import { lineageText } from "./lineage-text";
import { nextText } from "./lineage-next-text";
import css from "./Handover.module.css";
import style from "./Lineage.module.css";

type Slot = { source: Loaded; choice: Choice };
type Jump = (side: Side, index: number) => void;
const JumpToReview = createContext<Jump | undefined>(undefined);
export function ReceiptLink({ side, index }: { side: Side; index: number }) {
  const go = useContext(JumpToReview),
    c = lineageText(useInterfaceText());
  return go ? (
    <button type="button" className="analysis-action" data-lin-jump={side} onClick={() => go(side, index)}>
      {c.open}
    </button>
  ) : null;
}
function current(input: Loaded | undefined, s?: Slot) {
  if (input?.trace.problem || !input?.trace.calls.length) return;
  return reviewLineage(input, s?.source === input ? s.choice : { index: 0, files: {} });
}
export function LineageDesk({ inputs, fair, children }: { inputs: Inputs; fair: boolean; children: ReactNode }) {
  const [slots, set] = useState<Partial<Record<Side, Slot>>>({}),
    [past, retain] = useState<Observation[]>([]);
  const [preferences, prefs] = useState(defaults),
    [epoch, bump] = useState(0),
    [notice, show] = useState("");
  const ticket = useRef(0),
    input = useRef<HTMLInputElement>(null),
    panel = useRef<HTMLDetailsElement>(null),
    status = useRef<HTMLDivElement>(null);
  const focus = useFocusAfterAction(status);
  const t = useInterfaceText(),
    c = lineageText(t),
    n = nextText(t);
  useEffect(
    () => () => {
      ticket.current++;
    },
    [],
  );
  if (sides.some((k) => slots[k] && slots[k]?.source !== inputs[k])) {
    set(
      Object.fromEntries(
        sides.filter((k) => slots[k] && slots[k]?.source === inputs[k]).map((k) => [k, slots[k]]),
      ),
    );
  }
  const rows = useMemo(() => ({ A: current(inputs.A, slots.A), B: current(inputs.B, slots.B) }), [inputs, slots]);
  const list = [rows.A, rows.B].filter((r): r is Report => !!r);
  const compare = rows.A && rows.B ? compareExecution(rows.A, rows.B, fair) : undefined;
  function edit(v: Preferences) {
    ticket.current++;
    prefs(v);
    show("");
  }
  function clear() {
    edit(defaults);
    set({});
    retain([]);
    bump((v) => v + 1);
    show(c.ok);
    focus();
  }
  async function load(file: File) {
    const id = ++ticket.current;
    try {
      const value = loadPreferences((await readReviewFile(file)).replace(/^\uFEFF/, ""));
      if (id !== ticket.current) return;
      prefs(value);
      show(c.ok);
    } catch {
      if (id !== ticket.current) return;
      show(c.invalid);
    }
    focus();
  }
  function change(side: Side, choice: Choice) {
    const source = inputs[side];
    if (source) {
      show("");
      set((old) => ({ ...old, [side]: { source, choice } }));
    }
  }
  const [jumps, mark] = useState({ A: 0, B: 0 });
  const target = useRef<Side | undefined>(undefined);
  useLayoutEffect(() => {
    const side = target.current;
    target.current = undefined;
    if (side) panel.current?.querySelector<HTMLButtonElement>('[data-lin-receipt="' + side + '"]')?.focus();
  }, [jumps]);
  function jump(side: Side, index: number) {
    if (!panel.current) return;
    panel.current.open = true;
    target.current = side;
    if (rows[side]?.choice.index !== index) change(side, { index, files: {} });
    mark((old) => ({ ...old, [side]: old[side] + 1 }));
  }
  return (
    <JumpToReview.Provider value={jump}>
      {children}
      {!!list.length && (
        <details className={css.root} ref={panel} data-lineage="">
          <summary>{c.title}</summary>
          <p>{c.lead}</p>
          {compare && (
            <div role="status" className={css.comparison} data-lin-comparison={compare}>
              {n[compare]}
            </div>
          )}
          <div className={css.pair}>
            {sides.map((side) => {
              const report = rows[side];
              return report ? (
                <LineageSide
                  key={[side, epoch, jumps[side], report.source.digest, report.source.requestDigest].join(":")}
                  report={report}
                  side={side}
                  preferences={preferences}
                  set={(v) => change(side, v)}
                  past={past}
                  remember={() => {
                    const o = observe(report);
                    if (o) retain((old) => [...old.slice(-31), o]);
                  }}
                />
              ) : null;
            })}
          </div>
          <details className={css.extra} data-lin-prefs="">
            <summary>{n.prefs}</summary>
            <label>
              {n.operation}
              <select
                data-lin-operation=""
                value={preferences.operation}
                onChange={(e) =>
                  edit({ ...preferences, operation: e.currentTarget.value as Preferences["operation"] })
                }
              >
                {(["unknown", "read", "write"] as const).map((k) => (
                  <option key={k} value={k}>
                    {k === "unknown" ? c.unknown : n[k]}
                  </option>
                ))}
              </select>
            </label>
            {(["audit", "trace"] as const).map((k) => (
              <label key={k} className={css.check}>
                <input
                  type="checkbox"
                  data-lin-pref={k}
                  checked={preferences[k]}
                  onChange={(e) => edit({ ...preferences, [k]: e.currentTarget.checked })}
                />
                {k === "audit" ? n.audit : n.requireTrace}
              </label>
            ))}
            <p>{n.privacy}</p>
            <div className={css.actions}>
              <button
                type="button"
                className="analysis-action"
                data-lin-save=""
                onClick={() => saveLocal(JSON.stringify(preferences, null, 2), "execution-check.json")}
              >
                {n.export}
              </button>
              <input
                hidden
                type="file"
                ref={input}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) void load(f);
                }}
              />
              <button
                type="button"
                className="analysis-action"
                data-lin-load=""
                onClick={() => input.current?.click()}
              >
                {n.load}
              </button>
              <button
                type="button"
                className="analysis-action"
                data-lin-counts=""
                onClick={() => saveLocal(shareLineage(list), "execution-counts.json")}
              >
                {n.share}
              </button>
            </div>
          </details>
          <div className={style.footer}>
            <button type="button" className="analysis-action" data-lin-clear="" onClick={clear}>
              {n.clear}
            </button>
            <div ref={status} className={css.notice} role="status" tabIndex={-1} data-lin-notice="">
              {notice}
            </div>
          </div>
        </details>
      )}
    </JumpToReview.Provider>
  );
}
