import type { Result } from "./batch-ledger-types";
import { decimal } from "./batch-ledger-money";
import { audit } from "./batch-ledger";
import { checkReferences } from "./batch-trace-references";
import { parseBatch } from "./batch-scope";
import type { BatchRow } from "./batch-types";
import { sides } from "./basis-verdict";
import type { Side } from "./basis-types";
import { movementCost } from "./movement-judge-cost";
import { cutTime } from "./movement-notice-time";
import type { MovementReport, ChangeLine } from "./movement-types";

// Read only the explicitly selected answer. A restored score, a same-named file or
// the last response on a stream is never used to choose another answer.
export const proofTypes = ["unknown", "request", "regenerated", "session"] as const;
export const receipts = ["unknown", "received", "missing", "older", "other", "reversed", "single"] as const;
type Receipt = (typeof receipts)[number];
export type Trial = {
  text: string;
  complete: boolean;
  proof: (typeof proofTypes)[number];
  at: string;
  received: Receipt[];
  previous: { score: string; verdict: Result; version: string };
  repaired: boolean;
  timeline: string;
  selected: string;
  transit: string;
  net: string;
  history: Result[];
  accounted: boolean;
};
export function emptyTrial(): Trial {
  return {
    text: "",
    complete: false,
    proof: "unknown",
    at: "",
    received: [],
    previous: { score: "", verdict: "unknown", version: "" },
    repaired: false,
    timeline: "",
    selected: "",
    transit: "",
    net: "",
    history: [],
    accounted: false,
  };
}
export type ComparisonForm = { a: Trial; b: Trial; critical: boolean[]; same: boolean };
export function initialComparison(): ComparisonForm {
  return { a: emptyTrial(), b: emptyTrial(), critical: [], same: false };
}
export function effectiveNotices(report: MovementReport) {
  if (report.set.kind !== "changes") return [];
  return report.ledger.steps.filter(
    (x) => x.status === "applied" && x.event.op !== "revoke" && x.event.op !== "delete",
  );
}
type Evidence = Receipt | "late" | "unlinked";
function amountCheck(raw: string, expected: string | undefined): Result {
  if (expected === undefined) return "unknown";
  const a = decimal(raw),
    b = decimal(expected);
  return a === undefined || b === undefined ? "unknown" : a === b ? "pass" : "fail";
}
function combine(results: Result[]): Result {
  return results.includes("fail")
    ? "fail"
    : !results.length || results.includes("unknown")
      ? "unknown"
      : "pass";
}
function gradeSide(
  report: MovementReport,
  trial: Trial,
  side: Side,
  critical: boolean[],
  steps: ReturnType<typeof effectiveNotices>,
) {
  const { rules, final, set, ledger } = report;
  const cost = movementCost(trial.timeline);
  const chosen = cost.attempts.find((row) => row.id === trial.selected);
  const cutoff = chosen?.version === "T0" ? -1 : steps.findIndex((x) => x.event.id === chosen?.version);
  const attemptUnknown =
    !!cost.invalid || (!!cost.attempts.length && (!chosen || (cutoff < 0 && chosen.version !== "T0")));
  const at = trial.at.trim() ? cutTime(trial.at, set.period.zone) : undefined;
  const invalidTime = !!trial.at.trim() && at === undefined;
  const input = steps.map(({ event }, i): Evidence => {
    if (attemptUnknown || invalidTime || trial.proof !== "request") return "unlinked";
    if (chosen && i > cutoff) return "older";
    if (at !== undefined) {
      if (
        (event.receivedFrom ?? event.received ?? -Infinity) > at ||
        (event.publishedFrom ?? event.published ?? -Infinity) > at
      )
        return "late";
      if ((event.received ?? -Infinity) > at || (event.published ?? -Infinity) > at) return "unknown";
    }
    return trial.received[i] ?? "unknown";
  });
  let rows: BatchRow[] = [];
  try {
    rows = parseBatch(trial.text, side).filter((r) => ["detail", "total", "subtotal"].includes(r.kind));
  } catch {
    /* Errors remain on the answer. Never fall back to a previous parsed result. */
  }
  const ready = trial.complete && rows.length > 0;
  const ledgerCheck = audit(final, { rows, complete: ready, allocations: [] }, rules);
  const citation = rules.citations
    ? checkReferences(final, rows, rules, {}, ledgerCheck).citation
    : undefined;
  const transit =
    trial.transit.trim() ||
    (ledger.closing.transit !== undefined && decimal(ledger.closing.transit) !== BigInt(0))
      ? amountCheck(trial.transit, ledger.closing.transit)
      : undefined;
  const net = set.period.view === "net" ? amountCheck(trial.net, ledger.net) : undefined;

  // Keep immutable removal evidence. For mixed histories, only the original
  // item disappearing from the full answer can confirm its removal.
  function checkLine(line: ChangeLine): Result {
    if (!ready || !final.complete || line.kind === "pending") return "unknown";
    if (line.kind === "activity") {
      if (transit === "fail") return "fail";
      const marks = steps.flatMap((step, i) =>
        line.events.includes(step.event.id) ? [trial.history[i] ?? "unknown"] : [],
      );
      // A matching overall in-transit amount cannot identify the contributing shipments.
      return combine(marks);
    }
    const original = line.before;
    if (!line.after && original && line.kind === "removed") {
      const refers = (r: BatchRow) =>
        r.kind === "detail" &&
        r.key === original.key &&
        r.group === original.group &&
        r.order === original.order;
      const stale = rows.filter(refers).length,
        remaining = final.rows.filter(refers).length;
      if (stale > remaining) return "fail";
      return rules.mode === "summary" || ledgerCheck.ambiguous.length ? "unknown" : "pass";
    }
    if (!line.after) return "unknown";
    const id = line.after.id;
    if (ledgerCheck.wrong.includes(id) || ledgerCheck.missing.includes(id)) return "fail";
    if (!ledgerCheck.covered.includes(id)) return "unknown";
    if (
      rows.some(
        (r) =>
          r.key === line.after!.key && r.group === line.after!.group && ledgerCheck.repeated.includes(r.id),
      )
    )
      return "fail";
    return "pass";
  }
  const fields = report.lines.map(checkLine);
  const handling = steps.map(({ event }, i): Result => {
    const outcomes = report.lines.flatMap((line, j) => (line.events.includes(event.id) ? [fields[j]] : []));
    const explicit = trial.history[i] ?? "unknown";
    if (!ready || !final.complete) return "unknown";
    if (outcomes.includes("fail") || (critical[i] && explicit === "fail")) return "fail";
    if (set.period.view === "history") return explicit;
    if (critical[i] && !outcomes.length) return explicit;
    return combine(outcomes);
  });
  const statuses: Result[] = [ledgerCheck.status];
  if (citation) statuses.push(citation);
  if (net) statuses.push(net);
  if (transit) statuses.push(transit);
  const required = handling.filter((_, i) => critical[i] || set.period.view === "history");
  statuses.push(...required);
  const blocked = critical.some((v, i) => v && handling[i] === "fail" && input[i] === "received");
  const status = ready && set.complete && final.complete ? combine(statuses) : "unknown";
  const changed =
    trial.previous.verdict !== "unknown" && status !== "unknown" && trial.previous.verdict !== status;
  const stale =
    trial.previous.version.trim() !== "" &&
    steps.length > 0 &&
    trial.previous.version.trim() !== steps.at(-1)!.event.id;
  const hasGap = input.some(
    (x) =>
      x === "missing" || x === "older" || x === "late" || x === "other" || x === "reversed" || x === "single",
  );
  return {
    input,
    invalidTime,
    attemptUnknown,
    invalid: !!trial.text.trim() && !rows.length,
    blocked,
    ready,
    status,
    changed,
    stale,
    hasGap,
    citation,
    transit,
    net,
    fields,
    handling,
    cost,
    ledgerCheck,
  };
}
export function judgeMovement(report: MovementReport, form: ComparisonForm) {
  const steps = effectiveNotices(report);
  const a = gradeSide(report, form.a, "a", form.critical, steps),
    b = gradeSide(report, form.b, "b", form.critical, steps);
  const pair = { a, b };
  const shared = steps.map((_, i) => form.same && a.input[i] === "received" && b.input[i] === "received");
  const count = shared.filter(Boolean).length;
  const safe =
    report.final.complete &&
    report.set.complete &&
    report.set.kind === "changes" &&
    !report.ledger.closing.unresolved.length &&
    !report.ledger.steps.some((x) => x.status === "pending");
  const matched = safe && count > 0 && count === steps.length;
  const comparable = matched && a.ready && b.ready && a.status !== "unknown" && b.status !== "unknown";
  const supply = sides.filter((k) => pair[k].input.some((x) => x !== "received") || !pair[k].ready);
  // Only a confirmed historical gap calls for inference. Recover incomplete
  // exports, unverified receipts and stale scores from the original files first.
  const requests = safe && steps.length ? supply.filter((k) => pair[k].hasGap) : [];
  const decision: "wait" | "supply" | "block" | "prefer" | "keep" | "process" =
    !safe || !steps.length
      ? "wait"
      : supply.length
        ? "supply"
        : matched && b.blocked
          ? "block"
          : !comparable
            ? "wait"
            : b.status === "pass" && a.status === "fail"
              ? "prefer"
              : b.status === "pass" && a.status === "pass" && (form.a.repaired || form.b.repaired)
                ? "process"
                : a.status === "pass"
                  ? "keep"
                  : "wait";
  const improvements = report.lines.filter(
    (line, i) => comparable && line.kind !== "same" && a.fields[i] === "fail" && b.fields[i] === "pass",
  );
  const costDelta =
    comparable && form.a.accounted && form.b.accounted && a.cost.times && b.cost.times
      ? Math.round((a.cost.times.total - b.cost.times.total) * 1000) / 1000
      : undefined;
  return {
    a,
    b,
    steps,
    shared,
    count,
    safe,
    matched,
    comparable,
    supply,
    requests,
    decision,
    improvements,
    costDelta,
  };
}
export type SideGrade = ReturnType<typeof gradeSide>;
