"use client";
import { useState, useRef, useMemo, useEffect } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { saveLocal } from "./PortableQueue";
import { useFocusAfterAction } from "./useFocusAfterAction";
import { sides, readReviewFile, type Inputs, type Side, type Loaded } from "./recheck-review";
import type { Alias } from "./recheck-config";
import { inspectTurn, initialSelection, compareTurns, type TurnSelection, type Turn } from "./handover-check";
import { readChecklist, defaultChecklist, shareCounts, type Checklist } from "./handover-files";
import { HandoverSide } from "./HandoverSide";
import { pairText } from "./handover-compare-text";
import { handoverText } from "./handover-text";
import { turnLabels } from "./handover-labels";
import css from "./Handover.module.css";

type Props = { inputs: Inputs; rules: string; same: boolean; fair: boolean; links: Alias[] };
type Slots = Partial<Record<Side, { source: Loaded; value: TurnSelection }>>;
function view(source: Loaded | undefined, slot: Slots[Side], rules: string) {
  if (!source || source.trace.problem || !source.trace.calls.length) return;
  const value = slot?.source === source ? slot.value : initialSelection(source);
  const report = inspectTurn(source, value, rules);
  return { source, value, report };
}
export function HandoverDesk(props: Props) {
  const { inputs } = props;
  const c = handoverText(useInterfaceText());
  if (!sides.some((side) => inputs[side]?.trace.calls.length && !inputs[side]?.trace.problem)) return null;
  return (
    <details className={css.root} data-handover="">
      <summary>{c.title}</summary>
      <Work {...props} />
    </details>
  );
}
function Work({ inputs, rules, same, fair, links }: Props) {
  const t = useInterfaceText(),
    c = handoverText(t),
    labels = turnLabels(t),
    p = pairText(t);
  const [slots, store] = useState<Slots>({});
  const [epoch, reset] = useState(0);
  const [q, prefs] = useState(defaultChecklist);
  const [notice, notify] = useState("");
  const status = useRef<HTMLDivElement>(null),
    input = useRef<HTMLInputElement>(null),
    ticket = useRef(0);
  const focus = useFocusAfterAction(status);
  useEffect(
    () => () => {
      ticket.current++;
    },
    [],
  );
  // Drop only the replaced side. The first B import must leave A usable.
  if (sides.some((s) => slots[s] && slots[s]?.source !== inputs[s])) {
    store(
      Object.fromEntries(
        sides.filter((s) => slots[s] && slots[s]?.source === inputs[s]).map((s) => [s, slots[s]]),
      ),
    );
  }
  const entries = useMemo(
    () => ({ A: view(inputs.A, slots.A, rules), B: view(inputs.B, slots.B, rules) }),
    [inputs, slots, rules],
  );
  const a = entries.A?.report,
    b = entries.B?.report;
  const comparison = a && b ? compareTurns(a, b, same, fair, links) : undefined;
  const rows = [a, b].filter((r): r is Turn => !!r);
  const counts = shareCounts(rows.map((r) => r.stats));
  function report(msg: string) {
    notify(msg);
    focus();
  }
  function save(name: string, raw: string) {
    try {
      saveLocal(raw, name + ".json");
      report(c.saved);
    } catch {
      report(c.problem.invalid);
    }
  }
  async function load(file: File) {
    const n = ++ticket.current;
    try {
      const parsed = readChecklist(await readReviewFile(file));
      if (ticket.current === n) {
        prefs(parsed);
        report(c.ready);
      }
    } catch {
      if (ticket.current === n) report(c.problem.invalid);
    }
  }
  function edit(value: Checklist) {
    ticket.current++;
    prefs(value);
    notify("");
  }
  function clear() {
    edit(defaultChecklist);
    store({});
    reset((n) => n + 1);
    report(
      t(
        "已清空续接材料，原工具记录仍保留。",
        "Trace cleared. Original tool records retained.",
        "已清空接續資料，原工具記錄仍保留。",
        "추적 자료를 지웠습니다. 원래 기록은 남습니다.",
        "確認資料を消去し、元の記録は保持しました。",
      ),
    );
  }
  return (
    <>
      <p>{c.lead}</p>
      {comparison && (
        <div className={css.comparison} role="status" data-turn-comparison={comparison}>
          <strong>{p.title}</strong>
          <p>
            {p.compare[comparison]}
            {comparison !== "aligned" && " · " + p.hold}
          </p>
          {rows.map((r) => (
            <p key={r === a ? "A" : "B"}>
              <b>{r === a ? "A" : "B"}</b> · {labels.status[r.match.status]} · {c.message}{" "}
              {r.match.result?.message ?? "—"}
            </p>
          ))}
        </div>
      )}
      <div className={css.pair}>
        {sides.map((side) => {
          const row = entries[side];
          return (
            row && (
              <HandoverSide
                key={[epoch, side, row.source.digest, row.source.requestDigest].join(":")}
                side={side}
                {...row}
                rules={rules}
                checklist={q}
                set={(value) => {
                  notify("");
                  store((old) => ({ ...old, [side]: { source: row.source, value } }));
                }}
              />
            )
          );
        })}
      </div>
      <details className={css.extra} data-turn-share="">
        <summary>{p.save}</summary>
        <label>
          {p.access}
          <select
            data-turn-access=""
            value={q.access}
            onChange={(e) => edit({ ...q, access: e.currentTarget.value as Checklist["access"] })}
          >
            {(["unknown", "read", "write"] as const).map((k) => (
              <option key={k} value={k}>
                {p[k]}
              </option>
            ))}
          </select>
        </label>
        {(["verifyField", "checkRepeat", "requireInput"] as const).map((k) => (
          <label className={css.check} key={k}>
            <input
              type="checkbox"
              data-turn-pref={k}
              checked={q[k]}
              onChange={(e) => edit({ ...q, [k]: e.currentTarget.checked })}
            />
            {p[k]}
          </label>
        ))}
        <p>{p.privacy}</p>
        <div className={css.actions}>
          <button
            type="button"
            className="analysis-action"
            data-turn-save=""
            onClick={() => save("turn-review", JSON.stringify(q, null, 2))}
          >
            {p.export}
          </button>
          <input
            type="file"
            ref={input}
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void load(f);
            }}
          />
          <button
            type="button"
            className="analysis-action"
            data-turn-load=""
            onClick={() => input.current?.click()}
          >
            {p.import}
          </button>
          <button
            type="button"
            className="analysis-action"
            data-turn-counts=""
            disabled={!rows.length}
            onClick={() => save("turn-counts", counts)}
          >
            {p.summary}
          </button>
        </div>
      </details>
      <div role="status" className={css.notice} data-turn-notice="" tabIndex={-1} ref={status}>
        {notice}
      </div>
      <div className={css.actions}>
        <button type="button" className="analysis-action" data-turn-clear="" onClick={clear}>
          {c.clear}
        </button>
      </div>
    </>
  );
}
