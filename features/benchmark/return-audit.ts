import {fieldPeople} from "./field-review";
import {countJsonMembers} from "@/lib/agent/benchmark-personal-json";
import { minimumOpportunities, readObservation, reuseDecision, summarizeValidated, type Observation } from "./follow-up";
import { type FirstUseReceipt, steps } from "./first-use";
import { buildWilsonInterval } from "./wilson-interval";

export const batchLimit = 100;
export type FileIssue = "size" | "json" | "invalid" | "conflict" | "shared";
export type AuditRow = { index: number; record?: Observation; issue?: FileIssue };
type ReceiptFile = Pick<File, "size" | "text">;

// The view keeps only validated fields. In particular, neither filenames nor
// uninterpreted JSON are retained in the audit, errors or downloadable summary.
export async function inspectReceipt(file: ReceiptFile, index: number): Promise<AuditRow> {
  if (file.size > 8192 || !file.size) return { index, issue: "size" };
  let data: unknown;
  try {
    const text=(await file.text()).replace(/^\uFEFF/, "");
    data=JSON.parse(text);
    // JSON.parse can silently round a fractional count to the expected integer.
    for (const [, key, raw] of text.matchAll(/("(?:\\.|[^"\\])*")\s*:\s*(-?[0-9.eE+-]+)/gu)) {
      const field = JSON.parse(key);
      if (field === "retries" && !/^[0-8]$/.test(raw)) throw Error("invalid retries");
      if (["required", "covered", "privateCommon", "common"].includes(field) && !/^\d+$/.test(raw))
        throw Error("invalid coverage");
    }
    let keys=0;
    JSON.stringify(data,(_,v)=>{if(v&&typeof v==="object"&&!Array.isArray(v))keys+=Object.keys(v).length;return v});
    if(countJsonMembers(text,true)!==keys)throw Error("ambiguous");
  } catch {
    return { index, issue: "json" };
  }
  try {
    return { index, record: await readObservation(data) };
  } catch {
    return { index, issue: "invalid" };
  }
}

export async function inspectReceipts(files: readonly ReceiptFile[]) {
  if (!files.length || files.length > batchLimit) throw new RangeError("batch size");
  return Promise.all(files.map((file, i) => inspectReceipt(file, i + 1)));
}

function median(sample: number[]) {
  if (!sample.length) return null;
  sample.sort((a, b) => a - b);
  const k = Math.floor(sample.length / 2);
  return sample.length % 2 ? sample[k] : (sample[k - 1] + sample[k]) / 2;
}

export function firstJourney(first: FirstUseReceipt[]) {
  const users = first.filter((r) => r.kind === "participant" && r.attempt === "first");
  const complete = users.filter((r) => r.seconds.length >= 4);
  const independent = complete.filter((r) => !r.helped && r.blockedAt === null);
  const stages = steps.map((_, i) => {
    const times = users.flatMap(({ seconds }) =>
      seconds.length > i ? [i ? seconds[i] - seconds[i - 1] : 0] : [],
    );
    return {
      reached: times.length,
      blocked: users.filter((r) => r.blockedAt === i).length,
      medianSeconds: median(times),
      stopped: i + 1 === steps.length ? 0 : users.filter((r) => r.seconds.length === i + 1).length,
    };
  });
  return {
    users: users.length,
    compared: complete.length,
    independent: independent.length,
    explained: independent.filter((r) => r.outcome !== "还没判断").length,
    assisted: complete.filter((r) => r.helped).length,
    toCompare: median(independent.map((r) => r.seconds[3])),
    stages,
  };
}

export function auditBatch(rows: readonly AuditRow[]) {
  const issues = new Map<number, FileIssue>();
  const owners = new Map<string, Map<string, number[]>>();
  const groups = new Map<string, AuditRow[]>();
  for (const row of rows) {
    const record = row.record;
    if (row.issue || !record) {
      issues.set(row.index, row.issue ?? "invalid");
      continue;
    }
    const id = record.first.participant;
    const list = groups.get(id) ?? [];
    list.push(row);
    groups.set(id, list);
    if (!("pair" in record)) continue;
    for (const run of [record.pair.before, record.pair.after]) {
      for (const key of [run.report, run.job, run.log]) {
        const ids = owners.get(key) ?? new Map<string, number[]>();
        ids.set(id, [...(ids.get(id) ?? []), row.index]);
        owners.set(key, ids);
      }
    }
  }
  for (const ids of owners.values()) {
    if (ids.size > 1) for (const list of ids.values()) for (const index of list) issues.set(index, "shared");
  }
  // File numbers only. Never expose participant identifiers in the UI or export.
  const opportunities: { index: number; result: NonNullable<Observation["result"]>; evidenceIndex?: number }[] = [];
  const linkedReplies = new Set<number>();
  const records: Observation[] = [];
  const first: FirstUseReceipt[] = [];
  const duplicates: number[] = [];
  const classifications = new Map<
    number,
    "internal" | "retest" | "unanswered" | "first" | "reply" | "duplicate"
  >();
  for (const group of groups.values()) {
    const seen = new Set<string>();
    const items: Observation[] = [];
    for (const { index, record } of group) {
      if (!record) continue;
      const key = JSON.stringify(record);
      if (seen.has(key)) {
        duplicates.push(index);
        classifications.set(index, "duplicate");
        continue;
      }
      seen.add(key);
      items.push(record);
      classifications.set(
        index,
        record.first.kind === "internal"
          ? "internal"
          : record.first.attempt !== "first"
            ? "retest"
            : record.result
              ? "reply"
              : "pair" in record
                ? "unanswered"
                : "first",
      );
    }
    try {
      summarizeValidated(items);
    } catch {
      for (const { index } of group) if (!issues.has(index)) issues.set(index, "conflict");
      continue;
    }
    const start = items.find((r) => r.first.attempt === "first");
    if (start) first.push(start.first);
    if (start?.first.kind === "participant" && start.first.seconds.length >= 4) {
      const reply = group.find(({record}) => record?.first.attempt === "first" && record.result);
      const result = reply?.record?.result;
      if (reply && result && result !== "lost" && result !== "none") {
        // A participant can supply a separate reply after sharing the two-run receipt.
        const evidence = reply.record && "pair" in reply.record
          ? reply
          : group.find(({record}) => record && "pair" in record);
        opportunities.push({ index: reply.index, result, evidenceIndex: evidence?.index });
        // Only a participant's own confirmed decision can establish a return.
        // A separate survey response is allowed after matching first-use and
        // pair evidence validated above. decision.sample means that the person
        // linked an answer to that decision. It is not a demo-data flag.
        const proof = evidence?.record;
        if (proof && "pair" in proof && proof.schema === "studio.follow-up.v4" &&
            proof.decision?.final && proof.pair.coverage && proof.pair.coverage.privateCommon > 0 &&
            proof.pair.coverage.required === proof.pair.coverage.covered &&
            (result === "self" || result === "reminded")) linkedReplies.add(reply.index);
      }
    }
    records.push(...items);
  }
  // Never silently drop a suspect record to produce a more favorable rate.
  const valid = issues.size === 0 && rows.length > 0;
  const reported=new Map(records.filter(row=>!!row.interruption).map(row=>[row.first.participant,row]));
  const interrupted=new Set(records.filter(row=>row.feedback==="interrupted"&&row.first.kind==="participant"&&row.first.attempt==="first"&&row.first.seconds.length>=4).map(row=>row.first.participant));
  const annotated=[...reported.values()];
  const recovery=valid?{
    pressureIncomplete:annotated.filter(row=>row.interruption?.cause==="pressure"&&row.result==="declined"&&interrupted.has(row.first.participant)).length,
    pressure:annotated.filter(row=>row.interruption?.cause==="pressure").length,
    declared:new Set([...reported.keys(),...interrupted]).size,
    unspecified:[...interrupted].filter(k=>!reported.has(k)).length,
    retries:annotated.reduce((sum,r)=>sum+r.interruption!.retries,0),
    voluntary:annotated.reduce((sum,r)=>sum+(r.result==="self"?r.interruption!.retries:0),0)
  }:null;
  return {
    people: valid ? fieldPeople(rows.filter(row => classifications.get(row.index) !== "duplicate")) : [],
    opportunities: valid ? opportunities : [],
    linkedReplies: valid ? linkedReplies : new Set<number>(),
    issues,
    recovery,
    duplicates,
    classifications,
    files: rows.length,
    journey: valid ? firstJourney(first) : null,
    summary: valid ? summarizeValidated(records) : null,
  };
}
export type BatchAudit = ReturnType<typeof auditBatch>;

// Only the batch reviewer can attest to real participants and opportunities.
// Reuse the survey denominator and review threshold. Never estimate a return
// rate from the subset willing to share both runs and a final decision.
export function verifiedSwitchVisits(audit: BatchAudit, confirmed: boolean) {
  if (!confirmed || !audit.summary || audit.issues.size ||
      audit.summary.opportunities < minimumOpportunities ||
      audit.summary.opportunities !== audit.opportunities.length) return null;
  const linked = audit.opportunities.filter(o => audit.linkedReplies.has(o.index));
  const voluntary = linked.filter(o => o.result === "self").length;
  const reminded = linked.filter(o => o.result === "reminded").length;
  return { total: voluntary + reminded, voluntary, reminded };
}

export function aggregateReceipt(audit: BatchAudit, confirmed: boolean) {
  const { summary, journey } = audit;
  if (!summary || !journey) return null;
  const decision = reuseDecision(summary, confirmed);
  const { opportunities, totals, strict, unknownOrigin, pending, participants } = summary;
  if (decision.rate == null) return null;
  return {
    schema: "studio.opportunity-summary.v2",
    unit: "distinct-respondent-first-switch",
    scope: "voluntary-sample-only",
    participants,
    opportunities,
    pending,
    unknownOrigin,
    voluntary: totals.self,
    strict,
    reminded: totals.reminded,
    assisted: totals.assisted,
    declined: totals.declined,
    noOpportunity: totals.none,
    lost: totals.lost,
    incomplete: summary.incomplete ?? 0,
    voluntaryRate: decision.rate,
    strictRate: decision.strictRate,
    voluntaryIntervalPercent: buildWilsonInterval(totals.self, opportunities),
    independentFirstComparisons: journey.independent,
    explained: journey.explained,
  };
}

export function repeatImpact(audit:BatchAudit,confirmed:boolean){
 const {summary,recovery}=audit;
 if(!summary||!recovery?.declared)return null;
 const {rate}=reuseDecision(summary,confirmed);
 const {voluntary,...counts}=recovery;
 return {...counts, comparison:rate!=null&&recovery.retries>0?{
  actual:rate,inflated:(summary.totals.self+voluntary)/(summary.opportunities+recovery.retries)
 }:null};
}
