import { useLayoutEffect, useRef, useState } from "react";
import { checks, materialize, checkpoint, persist, propose, type Note, type Check } from "./triage-notes";
import { closure, type Binding } from "./triage-anchor";
import { triageText } from "./triage-text";
import type { CauseReview, IntentReview, TriageLine, Symptom } from "./triage-types";
import css from "./Triage.module.css";
type Props = {
  locale: string;
  lines: TriageLine[];
  binding?: Binding;
  demo: boolean;
  step: number;
  turn: number;
  symptom: Symptom;
  intent: IntentReview;
  evidence: CauseReview;
  saved?: Note;
  onSave: (note: Note, review: boolean) => void;
};
export function TriageBookmarks(p: Props) {
  const { locale, lines, binding, step, turn, demo, symptom, intent, evidence } = p;
  const c = triageText(locale);
  const [base, setBase] = useState(p.saved);
  const [compare, show] = useState<{ local: Note; remote: Note }>();
  const conflict = useRef<HTMLDivElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  const wasComparing = useRef(false);
  useLayoutEffect(() => {
    if (compare) conflict.current?.focus();
    else if (wasComparing.current) saveButton.current?.focus();
    wasComparing.current = !!compare;
  }, [compare]);
  const [message, say] = useState("");
  const [next, select] = useState<Check | undefined>(base?.next[0]);
  const [busy, setBusy] = useState(false);
  const blocked = useRef(false);
  const reason = closure(symptom, intent, evidence);
  const [resolved, resolve] = useState<Note["closed"]>(base?.closed);
  const [deleted, disable] = useState(false);
  const [reopened, reopen] = useState(false);
  // A missing attachment after reopening isn't new evidence. Preserve the
  // recorded outcome, but never use it as an execution receipt for the draft.
  const contradicted =
    symptom === "execution"
      ? evidence.result === "conflict"
      : symptom === "missing"
        ? evidence.observedReply && evidence.incomplete
        : intent.compression !== "unknown" && intent.compression !== resolved;
  if (resolved && contradicted) {
    resolve(undefined);
    reopen(true);
  }
  const selected =
    next ??
    checks.find((k) => evidence.missing[0] === k) ??
    (symptom === "execution" ? "query" : symptom === "revision" ? "compression" : "response");
  const localNow = compare && { ...compare.local, ...checkpoint(lines, intent), closed: resolved };
  const combined = compare && base && localNow && propose(base, localNow, compare.remote);
  const contents = (n: Note, role: "quantity" | "goal" | "hold") =>
    binding
      ? materialize(n, binding, lines)
          ?.filter((m) => m.role === role)
          .map((m) => m.text)
          .join(" · ")
      : undefined;
  async function save(merging = false) {
    if (!binding || blocked.current || deleted) return;
    const note: Note =
      merging && combined
        ? combined.merged
        : {
            ...binding,
            step,
            turn,
            demo,
            symptom,
            id: base?.id ?? crypto.randomUUID(),
            edit: crypto.randomUUID(),
            ...checkpoint(lines, intent),
            study:
              JSON.stringify(base?.marks) === JSON.stringify(checkpoint(lines, intent).marks)
                ? base?.study
                : undefined,
            closed: resolved,
            next: base?.next.includes(selected) ? base.next : [selected],
          };
    setBusy(true);
    blocked.current = true;
    try {
      const result = await persist(merging ? compare?.remote : base, note);
      if (result.status === "saved") {
        const fresh = result.notes[0];
        setBase(fresh);
        if (merging) {
          resolve(fresh.closed);
          select(fresh.next[0]);
        }
        show(undefined);
        say(c.saved);
        reopen(false);
        p.onSave(fresh, merging);
      } else if (result.status === "other") {
        show({ local: note, remote: result.remote });
        say(c.other);
      } else if (result.status === "deleted") {
        disable(true);
        say(c.removed);
      } else say(c[result.status]);
    } catch {
      say(c.unavailable);
    } finally {
      blocked.current = false;
      setBusy(false);
    }
  }
  return (
    <section className={css.stack} data-triage-bookmark="">
      {!demo && symptom === "revision" && <small>{c.annotated}</small>}
      <h3>
        {c.history} · {c[symptom]}
      </h3>
      {base && (
        <p data-triage-prior="">
          {c.next} · {base.next.map((k) => c[k]).join(" / ")} {base.closed && " · " + c[base.closed]}
        </p>
      )}
      <p>{c.privacy}</p>
      <label>
        {c.next}
        <select
          data-triage-next=""
          value={selected}
          disabled={!!compare}
          onChange={(e) => {
            select(e.target.value as Check);
            say("");
          }}
        >
          {checks.map((k) => (
            <option key={k} value={k}>
              {c[k]}
            </option>
          ))}
        </select>
      </label>
      <div className={css.bar}>
        <button
          className="cc-button"
          type="button"
          data-triage-resolve=""
          disabled={!!compare || (!reason && !resolved)}
          aria-pressed={!!resolved}
          onClick={() => {
            resolve(resolved ? undefined : reason);
            reopen(false);
            say("");
          }}
        >
          {resolved ? c.reopen : c.confirm}
        </button>
        <span>{resolved ? c.resolved + " · " + c[resolved] : reason ? c[reason] : c.limited}</span>
      </div>
      {reopened && <p role="status">{c.changed}</p>}
      {compare ? (
        <div ref={conflict} tabIndex={-1} className={css.card} data-triage-merge="">
          <strong>{c.other}</strong>
          <p>{c.review}</p>
          {(
            [
              ["local", localNow ?? compare.local],
              ["other", compare.remote],
            ] as const
          ).map(([k, n]) => (
            <div key={k}>
              <strong>{c[k]}</strong> · {n.next.map((k) => c[k]).join(" / ")}
              {combined?.conflicts.map((role) => (
                <p key={role}>
                  {c[role]} · {contents(n, role) || "—"}
                </p>
              ))}
            </div>
          ))}
          {!combined && <p>{c.stale}</p>}
          <div className={css.bar}>
            <button
              type="button"
              className="cc-button"
              data-triage-cancel-merge=""
              onClick={() => {
                show(undefined);
                say("");
              }}
            >
              {c.cancel}
            </button>
            <button
              type="button"
              className="cc-primary"
              data-triage-accept-merge=""
              disabled={busy || !combined || !!combined.conflicts.length}
              onClick={() => void save(true)}
            >
              {c.merge}
            </button>
          </div>
        </div>
      ) : (
        <div className={css.bar}>
          <button
            type="button"
            className="cc-primary"
            data-triage-save=""
            ref={saveButton}
            onClick={() => void save()}
            disabled={!binding || busy || deleted}
          >
            {c.save}
          </button>
        </div>
      )}
      <p role="status" data-triage-notice="">
        {message}
      </p>
    </section>
  );
}
