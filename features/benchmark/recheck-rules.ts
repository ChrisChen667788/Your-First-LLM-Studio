import { evaluatePersonalJson } from "@/lib/agent/benchmark-personal-json";
import { isRecord, readObject } from "./portable-service-parser";
import type { RecheckCall, RecheckTrace, ReviewGrades, ReviewGrade, ReviewPair } from "./recheck-types";
import { checkToolTrace } from "./tool-expectation";
import { readRules, limit, type Rules, type Step } from "./recheck-rules-parse";

export { validRules, scrubRules, exampleRules } from "./recheck-rules-parse";

type Verdict = ReviewGrade["verdict"];
type Stage = "call" | "link" | "final";
type Reason =
  | "policy"
  | "forbidden"
  | "extra"
  | "type"
  | "value"
  | "missing"
  | "length"
  | "order"
  | "count"
  | "unverified"
  | "returnedError"
  | "invalid"
  | "timing";
export type Finding = {
  step: number;
  stage: Stage;
  path: string;
  reason: Reason;
  unknown: boolean;
  line?: number;
};
type Audit = { grade: ReviewGrade; findings: Finding[]; stages: Record<Stage, Verdict | "skip"> };
const pointer = (key: string) => key.replace(/~/g, "~0").replace(/\//g, "~1");
const absent = Symbol("absent");
// Only JSON Pointer through own members. No template evaluation, methods,
// refs, network or implicit array properties such as length.
function field(value: unknown, path: string) {
  if (!path) return value;
  for (const part of path.slice(1).split("/")) {
    const k = part.replace(/~1/g, "/").replace(/~0/g, "~");
    if (Array.isArray(value)) {
      if (!/^(0|[1-9]\d*)$/.test(k) || !Object.hasOwn(value, k)) return absent;
      value = value[Number(k)];
    } else if (isRecord(value) && Object.hasOwn(value, k)) value = value[k];
    else return absent;
  }
  return value;
}
type Mismatch = { path: string; reason: Reason };
function differences(
  expected: unknown,
  actual: unknown,
  path: string,
  exact: boolean,
  output: Mismatch[],
  depth = 0,
) {
  if (output.length >= 16) return;
  if (
    depth > 32 ||
    [expected, actual].some(
      (v) => typeof v === "number" && (!Number.isFinite(v) || (Number.isInteger(v) && !Number.isSafeInteger(v))),
    )
  ) {
    output.push({ path, reason: "unverified" });
    return;
  }
  if (expected === actual) return;
  if (Array.isArray(expected) && Array.isArray(actual)) {
    if (expected.length !== actual.length) output.push({ path, reason: "length" });
    for (let i = 0; i < Math.min(expected.length, actual.length); i++)
      differences(expected[i], actual[i], path + "/" + i, exact, output, depth + 1);
  } else if (isRecord(expected) && isRecord(actual)) {
    for (const [key, child] of Object.entries(expected)) {
      const target = path + "/" + pointer(key);
      if (output.length >= 16) break;
      if (!Object.hasOwn(actual, key)) output.push({ path: target, reason: "missing" });
      else differences(child, actual[key], target, exact, output, depth + 1);
    }
    if (exact)
      for (const key of Object.keys(actual)) {
        if (output.length >= 16) break;
        if (!Object.hasOwn(expected, key)) output.push({ path: path + "/" + pointer(key), reason: "extra" });
      }
  } else {
    const kind = (v: unknown) => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v);
    output.push({ path, reason: kind(expected) === kind(actual) ? "value" : "type" });
  }
}
function matches(step: Step, call: RecheckCall) {
  const check = checkToolTrace({ ok: true, kind: "chat", text: false, calls: [call] }, { ...step, count: 1 });
  return check.eligible && check.passed;
}
// As in the existing check, repeated names consume positions in order.
// Only within an explicit parallel batch can same-name arguments swap. Use
// bipartite matching there so a broad subset cannot steal a more specific call.
function align(steps: Step[], calls: RecheckCall[]) {
  const positions = steps.map(() => [] as number[]);
  const used = new Set<number>();
  const ambiguous = new Set<number>();
  for (const batch of new Set(steps.map((s) => s.batch))) {
    const slots = steps.flatMap((s, i) => (s.batch === batch ? Array<number>(s.count).fill(i) : []));
    const names = new Set(slots.map((i) => steps[i].name));
    for (const name of names) {
      const expected = slots.filter((i) => steps[i].name === name);
      const actual = calls
        .flatMap((call, index) => (call.name === name && !used.has(index) ? [index] : []))
        .slice(0, expected.length);
      const owners = new Map<number, number>();
      const allowed = expected.map((i) => actual.filter((j) => matches(steps[i], calls[j])));
      // With an excluded match, probe for an alternate assignment without
      // changing the deterministic alignment used to grade the calls.
      function assign(i: number, visited: Set<number>, excluded?: number): boolean {
        for (const j of allowed[i]) {
          const prev = owners.get(j);
          if (visited.has(j) || (j === excluded && prev === i)) continue;
          visited.add(j);
          if (prev === undefined || j === excluded || assign(prev, visited, excluded)) {
            if (excluded === undefined) owners.set(j, i);
            return true;
          }
        }
        return false;
      }
      for (let i = expected.length - 1; i >= 0; i--) assign(i, new Set());
      const matched = new Set(owners.values());
      const unmatched = expected.flatMap((_, k) => (matched.has(k) ? [] : [k]));
      const missing = unmatched.map((k) => expected[k]);
      if (expected.length > 1) {
        // A link requires a unique call, even if all permutations pass the
        // argument checks. Removing a forced edge reduces the match count.
        for (const [j, owner] of owners) {
          if ([owner, ...unmatched].some((i) => assign(i, new Set(), j))) ambiguous.add(expected[owner]);
        }
        for (const i of unmatched)
          if (unmatched.length > 1 || allowed[i].length) ambiguous.add(expected[i]);
      }
      for (const j of actual) {
        const owner = owners.get(j);
        const step = owner === undefined ? missing.shift()! : expected[owner];
        positions[step].push(j);
        used.add(j);
      }
    }
  }
  return { positions, used, ambiguous };
}

const status = (events: Finding[]): Verdict =>
  events.some((f) => !f.unknown) ? "fail" : events.length ? "unknown" : "pass";
function audit(trace: RecheckTrace, rules: Rules, conflict?: string): Audit {
  const findings: Finding[] = [],
    calls = trace.calls;
  const stages: Audit["stages"] = {
    call: "unknown",
    link: rules.links.length ? "unknown" : "skip",
    final: rules.final ? "unknown" : "skip",
  };
  const uncertain: Audit = { findings, stages, grade: { verdict: "unknown", critical: false, paths: [] } };
  if (
    trace.problem ||
    trace.kind === "unknown" ||
    calls.length > 32 ||
    new Set(calls.map((c) => c.session)).size > 1
  )
    return uncertain;
  function note(stage: Stage, step: number, path: string, reason: Reason, line?: number) {
    findings.push({ stage, step, path, reason, line, unknown: reason === "unverified" });
  }
  if(conflict) note("call",1,"/request/"+conflict,"policy",calls[0]?.line);
  const { positions, used, ambiguous } = align(rules.steps, calls);
  if (trace.unmatched || calls.some((c) => c.state === "ambiguous" || c.state === "conflict")) {
    stages.link = "unknown";
    note("link", 1, "/results", "unverified");
  }
  if (calls.some((c) => c.state === "failed")) {
    stages.link = "unknown";
    for (const [j, c] of calls.entries())
      if (c.state === "failed") note("link", j + 1, "/results/" + (j + 1), "returnedError", c.resultLine);
  }
  for (const [j, call] of calls.entries()) {
    if (used.has(j)) continue;
    const forbidden = rules.forbid.includes(call.name);
    note(
      "call",
      rules.steps.length + 1,
      (forbidden ? "/forbidden/" : "/extra/") + (j + 1),
      forbidden ? "forbidden" : "extra",
      call.line,
    );
  }
  let prior = -1,
    stop = -1,
    batch = 0;
  rules.steps.forEach((step, i) => {
    const path = "/steps/" + (i + 1);
    const indices = positions[i];
    if (batch !== step.batch) {
      prior = stop;
      batch = step.batch;
    }
    if (indices.length !== step.count && (!step.optional || indices.length))
      note("call", i + 1, path + "/count", "count");
    for (const j of indices) {
      const call = calls[j];
      if (j < prior) note("call", i + 1, path, "order", call.line);
      stop = Math.max(stop, j);
      const diff: Mismatch[] = [];
      differences(step.args, call.args, path + "/arguments", step.exact, diff);
      for (const d of diff) note("call", i + 1, d.path, d.reason, call.argsLine ?? call.line);
    }
  });
  const finalIndex = rules.steps.length + 2;
  for (const [i, link] of rules.links.entries()) {
    const parent = calls[positions[link.from - 1][0]];
    const step = link.to === "final" ? finalIndex : link.to;
    const path = "/links/" + (i + 1);
    if (ambiguous.has(link.from - 1) || (link.to !== "final" && ambiguous.has(link.to - 1))) {
      note("link", step, path, "unverified");
      continue;
    }
    if (parent?.state !== "returned" || parent.result === undefined) {
      if (parent?.state !== "failed") note("link", step, path, "unverified", parent?.resultLine);
      continue;
    }
    const reference = field(parent.result, link.result);
    if (reference === absent) {
      note("link", step, path + "/result" + link.result, "unverified", parent.resultLine);
      continue;
    }
    let target: unknown, line: number | undefined;
    if (link.to === "final") {
      if (!trace.final || trace.final.length > limit) {
        note("link", step, path, "unverified");
        continue;
      }
      try {
        target = readObject(trace.final);
      } catch {
        note("link", step, path, "invalid");
        continue;
      }
    } else {
      const next = calls[positions[link.to - 1][0]];
      if (!next) {
        note("link", step, path, "unverified");
        continue;
      }
      if (parent.resultMessage != null) {
        if (parent.resultMessage >= next.message) {
          note("link", step, path, "timing", next.line);
          continue;
        }
      } else if (parent.resultLine === undefined || parent.resultLine === next.line) {
        note("link", step, path, "unverified", next.line);
        continue;
      } else if (parent.resultLine > next.line) {
        note("link", step, path, "timing", next.line);
        continue;
      }
      target = next.args;
      line = next.argsLine ?? next.line;
    }
    const actual = field(target, link.argument);
    const key = path + "/argument" + link.argument;
    if (actual === absent) {
      note("link", step, key, "missing", line);
      continue;
    }
    const diff: Mismatch[] = [];
    differences(reference, actual, key, true, diff);
    for (const d of diff) note("link", step, d.path, d.reason, line);
  }
  if (rules.final) {
    if (!trace.final?.trim() || trace.final.length > limit) note("final", finalIndex, "/final", "unverified");
    else {
      const evaluation = evaluatePersonalJson(trace.final, rules.final, "local-tool-review");
      for (const check of evaluation.evaluation?.checks ?? []) {
        if (check.status !== "fail" && !check.reason) continue;
        const path = "/final" + (check.differencePath ?? (check.key ? "/" + pointer(check.key) : ""));
        const reason =
          check.kind === "type"
            ? check.actual === "missing"
              ? "missing"
              : "type"
            : check.kind === "parse"
              ? "invalid"
              : "value";
        note("final", finalIndex, path, check.reason ? "unverified" : reason);
      }
      if (!evaluation.passed && !findings.some((f) => f.stage === "final"))
        note("final", finalIndex, "/final", evaluation.passed === null ? "unverified" : "invalid");
    }
  }
  for (const stage of ["call", "link", "final"] as const)
    if (stages[stage] !== "skip") stages[stage] = status(findings.filter((f) => f.stage === stage));
  findings.sort((a, b) => a.step - b.step);
  const verdict = status(findings);
  return {
    findings,
    stages,
    grade: {
      verdict,
      critical: verdict === "fail",
      paths: [...new Set(findings.filter((f) => !f.unknown).map((f) => f.path))],
    },
  };
}

export type Reviews = Partial<Record<"A" | "B", Audit>>;
export function reviewRules(pair: ReviewPair, raw: string): Reviews {
  const { value } = readRules(raw);
  if (!value) return {};
  const reports: Reviews = {};
  for (const side of ["A", "B"] as const) {
    const source = pair[side];
    if (!source) continue;
    try {
      reports[side] = audit(source.trace, value, source.policyIssue);
    } catch {
      reports[side] = {
        findings: [],
        stages: { call: "unknown", link: "unknown", final: "unknown" },
        grade: { verdict: "unknown", critical: false, paths: [] },
      };
    }
  }
  return reports;
}
export function gradePair(pair: ReviewPair, raw: string): ReviewGrades {
  const { A, B } = reviewRules(pair, raw);
  const grades: ReviewGrades={ ...(A && { A: A.grade }), ...(B && { B: B.grade }) };
  for (const side of ["A", "B"] as const) {
    const conflict = pair[side]?.policyIssue;
    if (conflict && !grades[side]) grades[side]={verdict:"fail",critical:true,paths:["/request/"+conflict]};
  }
  return grades;
}
export function firstDifference({ A, B }: Reviews, comparable: boolean) {
  if (!comparable || !A || !B || A.stages.call === "unknown" || B.stages.call === "unknown") return;
  const id = (f: Finding) => JSON.stringify([f.path, f.reason]);
  const left = new Set(A.findings.map(id)),
    right = new Set(B.findings.map(id));
  return [...A.findings.filter((f) => !right.has(id(f))), ...B.findings.filter((f) => !left.has(id(f)))].sort(
    (x, y) => x.step - y.step,
  )[0];
}
