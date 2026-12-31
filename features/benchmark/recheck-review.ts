import { timingDigest } from "./portable-client-clock";
import { readObject } from "./portable-service-parser";
import { policyIssue, embeddedProfile, type RequestProfile, type Alias } from "./recheck-config";
import type { ReviewGrades, ReviewSource, RecheckTrace } from "./recheck-types";
import { parseRecheck } from "./recheck-trace";

export type Side = "A" | "B";
export const sides = ["A", "B"] as const;
export type Loaded = ReviewSource & { profile?: RequestProfile | null; requestDigest?: string };
export type Inputs = Partial<Record<Side, Loaded>>;
export const reviewLimit = 128 * 1024;
export async function readReviewFile(file: Pick<File, "size" | "arrayBuffer">) {
  if (!file.size || file.size > reviewLimit) throw Error("size");
  const bytes = await file.arrayBuffer();
  if (file.size !== bytes.byteLength) throw Error("read");
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
}
export async function reviewSource(raw: string): Promise<Loaded> {
  const text = raw.replace(/^\uFEFF/, "");
  const trace = parseRecheck(text);
  const profile = embeddedProfile(text);
  return { trace, digest: await timingDigest(raw), raw, profile, policyIssue: policyIssue(trace, profile) };
}
export function progressOf(trace: RecheckTrace) {
  if (trace.problem) return "invalid";
  if (trace.unmatched || trace.calls.some((c) => c.state === "conflict" || c.state === "ambiguous"))
    return "uncertain";
  if (!trace.calls.length) return trace.text ? "plain" : "empty";
  if (trace.calls.some((c) => c.state === "failed")) return "failure";
  if (trace.calls.some((c) => c.state === "missing")) return "missing";
  return trace.final?.trim() ? "answered" : "unfinished";
}
export function reviewNeeds(
  inputs: Inputs,
  grades: ReviewGrades,
  ms: Partial<Record<Side, number>>,
  fair: boolean,
) {
  const next: {
    side: Side;
    action: "file" | "host" | "answer" | "rules" | "inspect" | "compare" | "done";
    time?: number;
    critical: boolean;
  }[] = [];
  for (const side of sides) {
    const source = inputs[side];
    if (!source) continue;
    const state = progressOf(source.trace),
      grade = grades[side];
    const action =
      state === "invalid"
        ? "file"
        : state === "missing"
          ? "host"
          : state === "uncertain" || state === "failure" || grade?.critical
            ? "inspect"
            : state === "unfinished" || state === "empty"
              ? "answer"
              : !grade
                ? "rules"
                : grade.verdict !== "pass" || grade.critical
                  ? "inspect"
                  : inputs.A && inputs.B && !fair
                    ? "compare"
                    : "done";
    next.push({ side, action, time: action === "answer" ? ms[side] : undefined, critical: !!grade?.critical });
  }
  return next.sort((a, b) => Number(b.critical) - Number(a.critical));
}
// Only counters can leave via this export. No original field, tool, model,
// request, delivery address, timeline, verdict rationale or fingerprint.
export function reviewCounts(inputs: Inputs, grades: ReviewGrades) {
  const counts = {
    records: 0,
    unreadable: 0,
    plain: 0,
    requested: 0,
    returned: 0,
    failed: 0,
    missing: 0,
    conflict: 0,
    unmatched: 0,
    duplicates: 0,
    answers: 0,
    passed: 0,
    blocked: 0,
    pending: 0,
  };
  for (const side of sides) {
    const v = inputs[side];
    if (!v) continue;
    counts.records++;
    const t = v.trace;
    if (t.problem) {
      counts.unreadable++;
      counts.pending++;
      continue;
    }
    const g = grades[side];
    if (!g || g.verdict === "unknown") counts.pending++;
    else if (g.critical || g.verdict === "fail") counts.blocked++;
    else if (["plain", "answered"].includes(progressOf(t))) counts.passed++;
    else counts.pending++;
    if (progressOf(t) === "plain") counts.plain++;
    if (t.final?.trim()) counts.answers++;
    counts.unmatched += t.unmatched ?? 0;
    for (const call of t.calls) {
      counts.requested++;
      counts.duplicates += call.duplicates ?? 0;
      counts[call.state === "ambiguous" ? "conflict" : call.state]++;
    }
  }
  return JSON.stringify({ format: "studio.tool-counts.v1", counts }, null, 2);
}
const format = "studio.tool-links.v1";
const bindingKeys = ["A", "B", "configA", "configB", "rules", "aliases"] as const;
type Keys = (typeof bindingKeys)[number];
export type Binding = Record<Keys, string | null>;
export async function bindingFor(inputs: Inputs, rules: string, links: Alias[]): Promise<Binding> {
  const config = async (source?: Loaded) =>
    source?.requestDigest ?? (source?.profile ? await timingDigest(JSON.stringify(source.profile)) : null);
  return {
    A: inputs.A?.digest ?? null,
    B: inputs.B?.digest ?? null,
    configA: await config(inputs.A),
    configB: await config(inputs.B),
    rules: rules ? await timingDigest(rules) : null,
    aliases: links.length ? await timingDigest(JSON.stringify(links)) : null,
  };
}
export async function saveBinding(value: Binding) {
  return JSON.stringify({ format, ...value, check: await timingDigest(JSON.stringify(value)) }, null, 2);
}
export async function readBinding(raw: string): Promise<Binding> {
  if (raw.length > 2048) throw Error("size");
  const data = readObject(raw);
  if (data.format !== format || Object.keys(data).length !== bindingKeys.length + 2) throw Error("format");
  const result = {} as Binding;
  for (const k of bindingKeys) {
    const v = data[k];
    if (v !== null && (typeof v !== "string" || !/^[0-9a-f]{64}$/.test(v))) throw Error("invalid");
    result[k] = v;
  }
  if (!result.rules || (!result.A && !result.B) || data.check !== (await timingDigest(JSON.stringify(result))))
    throw Error("binding");
  return result;
}
export function bindingChanges(expected: Binding, actual: Binding) {
  return bindingKeys.filter((key) => actual[key] !== expected[key]);
}
export function canTransferRules(raw: string) {
  // Only an explicitly previewed task, never an executable, account or endpoint.
  try {
    const doc = readObject(raw);
    const sensitive = (key: string) =>
      /(auth|password|passwd|secret|token|apikey|server|endpoint|cookie|account|credential|executor|callback|url|host|header|signature|email|密码|密钥|密碼|金鑰|口令|パスワード|비밀번호)/i.test(
        key.normalize("NFKC").replace(/[\p{Cf}\p{Cc}\s_.-]/gu, ""),
      );
    const safe = (v: unknown): boolean => {
      if (typeof v === "string")
        return !/(:\/\/|file:|localhost|www\.|(?:\d{1,3}\.){3}\d{1,3}|@|bearer\s|(?:^|\s)sk-[\w-]{8,}|[a-z]:\\|\/(?:Users|home)\/|data:)/i.test(
          v,
        );
      if (!v || typeof v !== "object") return true;
      return Object.entries(v).every(
        ([key, item]) =>
          !sensitive(key) &&
          // Field selectors are data, too. Both a final key and any segment of
          // a JSON Pointer may identify a credential passed by a tool.
          !(typeof item === "string" && ["key", "result", "argument"].includes(key) && sensitive(item)) &&
          safe(key) &&
          safe(item),
      );
    };
    return safe(doc);
  } catch {
    return false;
  }
}
