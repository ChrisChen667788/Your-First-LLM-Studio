import type { BatchRow, BatchRules, Manifest, Trace } from "./batch-types";
import type { Audit, Result } from "./batch-ledger-types";
import { checkReferences, splitLocators, type ReferenceCheck } from "./batch-trace-references";
export type { ReferenceCheck } from "./batch-trace-references";

export const endings = ["unknown", "complete", "stream", "export"] as const;
export const receipts = ["none", "rejected", "partial", "preview", "other"] as const;
export const stages = ["transcribed", "retrieved", "actual"] as const;
export type Stage = (typeof stages)[number];
// Raw locators, scores and overrides are ephemeral. Never put the form in the journal.
export type TraceForm = {
  finish: (typeof endings)[number];
  linked: boolean;
  all: boolean;
  transcribed: string;
  retrieved: string;
  actual: string;
  receipt: (typeof receipts)[number];
  refused: string;
  verdicts: string;
  score: string;
  refs: Record<string, string>;
};
export const createTrace = (): TraceForm => ({
  finish: "unknown",
  linked: false,
  all: false,
  transcribed: "",
  retrieved: "",
  actual: "",
  receipt: "none",
  refused: "",
  verdicts: "",
  score: "",
  refs: {},
});
export type StageRead = { present: string[]; absent: string[]; conflicts: string[]; invalid: boolean };
export type RowGap = {
  id: string;
  from: "source" | Stage;
  to: Stage | "answer" | "stream" | "export" | "unresolved" | "conflict";
  missing: Stage[];
};
export type TraceResult = Trace & {
  complete: boolean;
  citation: Result;
  references: ReferenceCheck[];
  stage: Record<Stage, StageRead>;
  gaps: RowGap[];
  judged: string[];
  conflicts: string[];
  invalidVerdict: boolean;
  invalidReceipt: boolean;
  score: string;
};
export function pagesOf(row: BatchRow) {
  return new Set([row.page, ...(row.pages ?? [])]);
}

function stageRead(details: BatchRow[], text: string, all = false, refused: string[] = []): StageRead {
  const ids = new Set(details.map((r) => r.id));
  const present = new Set(all ? ids : []),
    absent = new Set(refused);
  const tokens = splitLocators(text);
  let invalid = tokens === undefined;
  for (const raw of tokens ?? []) {
    const negative = raw.startsWith("-");
    const id = negative ? raw.slice(1) : raw;
    if (!ids.has(id)) {
      invalid = true;
      continue;
    }
    (negative ? absent : present).add(id);
  }
  const conflicts = Array.from(present).filter((id) => absent.has(id));
  for (const id of conflicts) {
    present.delete(id);
    absent.delete(id);
  }
  return { present: [...present], absent: [...absent], conflicts, invalid };
}

function judgeRows(ids: Set<string>, text: string) {
  const seen = new Map<string, string>(),
    conflicts = new Set<string>();
  const tokens = splitLocators(text);
  let invalidVerdict = tokens === undefined;
  for (const v of tokens ?? []) {
    const [id, label = "", ...extra] = v.split("=");
    if (!ids.has(id) || extra.length || (v.includes("=") && !label)) {
      invalidVerdict = true;
      continue;
    }
    const known = seen.get(id);
    if (known && label && known !== label) conflicts.add(id);
    seen.set(id, known || label);
  }
  return {
    judged: [...seen.keys()].filter((id) => !conflicts.has(id)),
    conflicts: [...conflicts],
    invalidVerdict,
  };
}

export function traceBatch(
  manifest: Manifest,
  rows: BatchRow[],
  rules: BatchRules,
  form: TraceForm,
  audit?: Audit,
): TraceResult {
  const details = manifest.rows.filter((row) => row.kind === "detail");
  const ids = new Set(details.map((x) => x.id));
  const pages = new Set(details.flatMap((r) => [...pagesOf(r)]));
  const receipt = form.receipt === "rejected" || form.receipt === "partial";
  const refused = splitLocators(form.refused);
  const declined = new Set(refused);
  // Partial processing must name the actual rows not processed. A page number
  // alone does not identify which lines were discarded.
  const invalidReceipt =
    receipt &&
    (!refused?.length || refused.some((k) => (form.receipt === "rejected" ? !pages.has(k) : !ids.has(k))));
  const dropped =
    receipt && !invalidReceipt && form.linked
      ? details
          .filter((r) =>
            form.receipt === "rejected" ? [...pagesOf(r)].some((id) => declined.has(id)) : declined.has(r.id),
          )
          .map((r) => r.id)
      : [];
  const complete = form.linked && form.finish === "complete";
  const stage = {
    transcribed: stageRead(details, form.transcribed),
    retrieved: stageRead(details, form.linked ? form.retrieved : ""),
    actual: stageRead(details, form.linked ? form.actual : "", form.linked && form.all, dropped),
  };
  const ambiguous =
    !form.linked ||
    invalidReceipt ||
    stage.actual.invalid ||
    form.receipt === "preview" ||
    form.receipt === "other";
  if (ambiguous) {
    stage.actual.present = [];
    stage.actual.absent = [];
  }
  const received = stage.actual.present,
    missing = stage.actual.absent;
  const verified = new Set([...received, ...missing]);
  const unknown = [...ids].filter((id) => !verified.has(id));
  const omitted = new Set(audit?.missing);
  // An incomplete export leaves its unmatched rows pending in the ledger.
  // Localize those gaps at the recorded interruption, never at the model.
  if (!complete && (form.finish === "export" || form.finish === "stream")) {
    const ambiguousKeys = new Set(audit?.collisions.flat());
    for (const id of audit?.pending ?? []) if (!ambiguousKeys.has(id)) omitted.add(id);
  }
  const lookup = stages.map((k) => ({
    k,
    seen: new Set(stage[k].present),
    absent: new Set(stage[k].absent),
    conflict: new Set(stage[k].conflicts),
  }));
  const gaps: RowGap[] = [];
  for (const id of ids) {
    const lost = lookup.filter((s) => s.absent.has(id)).map((s) => s.k);
    const clash = lookup.find((x) => x.conflict.has(id));
    let from: RowGap["from"] = "source";
    for (const x of lookup) {
      if (x.absent.has(id) || x.conflict.has(id)) break;
      if (x.seen.has(id)) from = x.k;
    }
    if (clash || lost.length) gaps.push({ id, from, to: clash ? "conflict" : lost[0], missing: lost });
    if (!verified.has(id) && !lost.length && !clash) gaps.push({ id, from, to: "unresolved", missing: [] });
    if (lookup[2].seen.has(id) && omitted.has(id) && rules.mode !== "summary")
      gaps.push({
        id,
        from: "actual",
        to: complete
          ? "answer"
          : form.linked && (form.finish === "export" || form.finish === "stream")
            ? form.finish
            : "unresolved",
        missing: [],
      });
  }
  const { citation, references } = checkReferences(manifest, rows, rules, form.refs, audit);
  return {
    received,
    missing,
    unknown,
    complete,
    citation,
    references,
    stage,
    gaps,
    invalidReceipt,
    ...judgeRows(ids, form.linked ? form.verdicts : ""),
    score: form.score,
  };
}
