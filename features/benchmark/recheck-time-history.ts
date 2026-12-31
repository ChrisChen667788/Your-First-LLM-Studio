import { maxTimingBytes, timingDigest } from "./portable-client-clock";
import { gradePair } from "./recheck-rules";
import { parseRecheck } from "./recheck-trace";
import { embeddedProfile, configComparison, policyIssue } from "./recheck-config";
import {
  readClockObject,
  singleSession,
  readToolClock,
  toolClockFormat,
  ToolClockError,
  type ToolClock,
  type RoundId,
} from "./recheck-time";
import type { ReviewGrade, ReviewSource } from "./recheck-types";

export type GradedRound = {
  run: RoundId;
  request: string;
  digest: string;
  grade?: ReviewGrade;
};
export const historyLimit = 32;
export function summarizeToolRounds(input: readonly GradedRound[]) {
  const counts = {
    fresh: 0,
    cached: 0,
    regraded: 0,
    unknown: 0,
    conflict: 0,
    duplicate: 0,
    recovered: 0,
    relapsed: 0,
    stable: 0,
  };
  // A request ID must identify a single piece of original evidence, regardless
  // of file order. A re-grade or cache hit has no independent attempt.
  const groups = new Map<number, GradedRound[]>(),
    ids = new Map<string, Set<number>>();
  for (const row of input) {
    if (row.run.kind !== "fresh") {
      counts[row.run.kind]++;
      continue;
    }
    const key = row.run.round;
    const byRound = groups.get(key) ?? [];
    byRound.push(row);
    groups.set(key, byRound);
    const byRequest = ids.get(row.request) ?? new Set();
    byRequest.add(key);
    ids.set(row.request, byRequest);
  }
  const paths = new Map<string, { bad: number; recovered?: number; passes: number }>();
  const changes: { path: string; bad: number; recovered: number; relapsed: number | null }[] = [];
  let last = 0;
  for (const round of Array.from(groups.keys()).sort((a, b) => a - b)) {
    const rows = groups.get(round)!;
    const first = rows[0];
    if (last + 1 !== round) paths.clear();
    last = round;
    if (
      rows.some(
        (r) =>
          r.request !== first.request ||
          r.digest !== first.digest ||
          ids.get(r.request)!.size > 1 ||
          r.grade?.verdict !== first.grade?.verdict ||
          r.grade?.critical !== first.grade?.critical ||
          JSON.stringify(r.grade?.paths) !== JSON.stringify(first.grade?.paths),
      )
    ) {
      counts.conflict += rows.length;
      paths.clear();
      continue;
    }
    counts.duplicate += rows.length - 1;
    const g = first.grade;
    if (!first.request || !first.digest || !g || g.verdict === "unknown") {
      counts.unknown++;
      paths.clear();
      continue;
    }
    counts.fresh++;
    if (g.verdict === "pass" && !g.critical) {
      for (const [path, v] of paths) {
        if (!v.recovered) {
          counts.recovered++;
          v.recovered = round;
          changes.push({ path, bad: v.bad, recovered: round, relapsed: null });
        }
        v.passes++;
      }
    } else {
      // A failure on some other field does not verify this field's recovery.
      for (const v of paths.values()) v.passes = 0;
      for (const path of new Set(g.paths)) {
        const old = paths.get(path);
        if (old?.recovered) {
          counts.relapsed++;
          const change = changes.findLast((c) => c.path === path && c.recovered === old.recovered);
          if (change) change.relapsed = round;
        }
        paths.set(path, { bad: round, passes: 0 });
      }
    }
  }
  counts.stable = Array.from(paths.values()).filter((v) => v.passes >= 2).length;
  return { counts, changes };
}

type FileLike = Pick<File, "size" | "arrayBuffer">;
export async function readTimeFile(file: FileLike) {
  if (!file.size || file.size > maxTimingBytes) throw new ToolClockError("limit");
  const bytes = await file.arrayBuffer();
  if (bytes.byteLength !== file.size) throw new ToolClockError("format");
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
}
// Keep the original spelling when applying one rule across all attempts.
// A mapping approved for the current B file never applies to previous files.
export function originalNames(source: ReviewSource) {
  const rawTrace = parseRecheck(source.raw.replace(/^\uFEFF/, ""));
  return (
    rawTrace.calls.length === source.trace.calls.length &&
    rawTrace.calls.every((call, i) => call.name === source.trace.calls[i].name)
  );
}
// Every historical grade comes from re-running the same local rule on
// digest-matched source bytes. Never accept a claimed score from a sidecar.
export async function readToolHistory(
  source: ReviewSource,
  clock: ToolClock,
  rules: string,
  files: readonly FileLike[],
  active: () => boolean = () => true,
) {
  // A supplementary request selected for one reply cannot authenticate older runs.
  if ("requestDigest" in source && source.requestDigest) throw new ToolClockError("scope");
  if (!clock.run || clock.digest !== source.digest || !originalNames(source) || !singleSession(source))
    throw new ToolClockError("scope");
  const currentProfile = embeddedProfile(source.raw.replace(/^\uFEFF/, ""));
  if (files.length > historyLimit || files.reduce((n, f) => n + f.size, 0) > 4 * 1024 * 1024)
    throw new ToolClockError("limit");
  const originals = new Map<string, ReviewSource>();
  const timings: { raw: string; digest: string }[] = [];
  for (const file of files) {
    if (!active()) return;
    const raw = await readTimeFile(file);
    let format: unknown;
    try {
      format = JSON.parse(raw.replace(/^\uFEFF/, ""))?.format;
    } catch {
      /* stream */
    }
    if (format === toolClockFormat) {
      const data = readClockObject(raw);
      if (typeof data.digest !== "string") throw new ToolClockError("digest");
      timings.push({ raw, digest: data.digest });
    } else {
      const digest = await timingDigest(raw);
      originals.set(digest, { raw, digest, trace: parseRecheck(raw.replace(/^\uFEFF/, "")) });
    }
  }
  const result: GradedRound[] = [];
  const seen = new Set<string>();
  for (const item of timings) {
    if (!active()) return;
    const trace = originals.get(item.digest);
    if (!trace) throw new ToolClockError("unpaired");
    const entry = await readToolClock(trace, item.raw);
    const previousProfile = embeddedProfile(trace.raw.replace(/^\uFEFF/, ""));
    if (
      !singleSession(trace) ||
      ((currentProfile !== undefined || previousProfile !== undefined) &&
        (!currentProfile ||
          !previousProfile ||
          !configComparison({ A: currentProfile, B: previousProfile }, []).valid))
    )
      throw new ToolClockError("scope");
    if (
      !entry.run ||
      entry.run.task !== clock.run.task ||
      entry.run.candidate !== clock.run.candidate ||
      entry.service !== clock.service ||
      trace.trace.model !== source.trace.model
    )
      throw new ToolClockError("scope");
    seen.add(item.digest);
    const grade = gradePair({ A: { ...trace, policyIssue: policyIssue(trace.trace, previousProfile) } }, rules).A;
    result.push({ request: entry.request, digest: entry.digest, run: entry.run, grade });
  }
  if (!result.length || seen.size !== originals.size) throw new ToolClockError("unpaired");
  return result;
}
