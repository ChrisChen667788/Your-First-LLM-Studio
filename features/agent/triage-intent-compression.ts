import type { TriageLine } from "./triage-types";
import { demoLines, demoNotes, type IntentMark } from "./triage-intent";

export type Retention = "original" | "summary" | "omitted" | "unknown";
export type IntentVersion = {
  series: string;
  version: number;
  originals?: TriageLine[];
  summary?: string;
  // Explicit semantic annotations. Counts or a partial summary alone cannot prove absence.
  mentions?: string[];
  reviewed?: string[];
  length?: number;
  method?: string;
  ranges?: [number, number][];
};
export type SampleEvidence = "full" | "gap" | "counts" | "kept";

export function sampleVersions(locale: string, evidence: SampleEvidence): IntentVersion[] {
  const sources = demoLines(locale, "main");
  const marks = demoNotes(locale, "main").marks;
  const [goal, three] = marks;
  const common = { series: "ticket", method: "estimated", reviewed: marks.map(m => m.id) };
  const stale = evidence === "kept" ? {
    originals: sources.slice(1), summary: goal.text, mentions: [goal.id], ranges: [[5, 7]] as [number, number][],
  } : {
    originals: [], summary: sources[0].text, mentions: [goal.id, three.id], ranges: [[5, 6]] as [number, number][],
  };
  const samples: IntentVersion[] = [
    { ...common, version: 0, length: 384, ranges: [[1, 7]], originals: sources, mentions: [] },
    { ...common, version: 1, length: 220, ranges: [[5, 7]], originals: sources.slice(1), summary: goal.text, mentions: [goal.id] },
    { ...common, version: 2, length: 220, ...stale },
    { ...common, version: 3, length: 224, ...stale },
  ];
  if (evidence === "gap") return samples.filter(s => s.version !== 1);
  if (evidence === "counts") return samples.map(({ series, version }) => ({ series, version }));
  return samples;
}

export function retention(mark: IntentMark, sources: TriageLine[], snapshot: IntentVersion): Retention {
  const source = sources.find(line => line.turn === mark.turn && line.text.includes(mark.text));
  if (!source) return "unknown";
  if (snapshot.originals?.some(line => line.turn === source.turn && line.text === source.text)) return "original";
  if (snapshot.summary?.trim() && snapshot.mentions?.includes(mark.id)) return "summary";
  if (snapshot.reviewed?.includes(mark.id) && snapshot.originals && snapshot.mentions) return "omitted";
  return "unknown";
}

function chronological(versions: IntentVersion[]) {
  return [...versions].sort((a, b) => a.version - b.version);
}

export function firstLoss(mark: IntentMark, sources: TriageLine[], versions: IntentVersion[]) {
  if (new Set(versions.map(s => s.series)).size !== 1 ||
      new Set(versions.map(s => s.version)).size !== versions.length) return;
  let last: number | undefined;
  for (const version of chronological(versions)) {
    const status = retention(mark, sources, version);
    if (status === "original" || status === "summary") last = version.version;
    if (status === "omitted" && last !== undefined) {
      return { from: last, to: version.version, exact: version.version === last + 1 };
    }
  }
}

function validCount(count?: number): count is number {
  return count !== undefined && Number.isSafeInteger(count) && count >= 0;
}

export function compressionTrend(versions: IntentVersion[]) {
  let stalled = 0;
  const sorted = chronological(versions);
  const duplicate = new Set(sorted.map(v => v.version)).size !== sorted.length;
  const steps = sorted.slice(1).map((after, index) => {
    const before = sorted[index];
    const comparable = !duplicate && before.series === after.series && before.version + 1 === after.version &&
      before.method && after.method === before.method;
    const delta = comparable && validCount(before.length) && validCount(after.length)
      ? after.length - before.length : undefined;
    stalled = delta !== undefined && delta >= 0 ? stalled + 1 : 0;
    return { before, after, delta };
  });
  return { steps, stop: stalled >= 2 };
}

// One estimate per complete exchange. Shared turns and tool results must not be double counted.
export function intentBudget(lines: TriageLine[], active: IntentMark[], pinned: string[], window: number, reserve: number) {
  const included = active.filter(m => m.role === "hold" || pinned.includes(m.id));
  const groups = [...new Set(included.map(m => m.turn))].map(turn => {
    const matches = lines.filter(line => line.turn === turn);
    const cost = matches.length === 1 ? matches[0].groupTokens : undefined;
    return { turn, cost: validCount(cost) && cost > 0 ? cost : undefined };
  });
  const total = groups.reduce((sum, group) => sum + (group.cost ?? 0), reserve);
  const known = validCount(window) && window > 0 && validCount(reserve) && validCount(total) &&
    groups.every(group => group.cost !== undefined);
  return { groups, total: known ? total : undefined, overflow: known ? Math.max(0, total - window) : undefined };
}

export type VersionNote = {
  version: string; summary: string; from: string; to: string;
  length: string; method: string; annotations: Record<string, Retention>;
};

export function checkedVersion(input: VersionNote, marks: IntentMark[], lines: TriageLine[]): IntentVersion | undefined {
  const version = Number(input.version);
  const from = Number(input.from), to = Number(input.to);
  if (!input.version || !validCount(version) || (input.length && !validCount(Number(input.length)))) return;
  if ((input.from || input.to) && (!validCount(from) || !validCount(to) || from < 1 || from > to)) return;
  const marked = (value: Retention) => marks.filter(m => input.annotations[m.id] === value);
  const mentioned = marked("summary");
  if (mentioned.length && !input.summary.trim()) return;
  const originalTurns = new Set(marked("original").map(m => m.turn));
  const originals = lines.filter(line => originalTurns.has(line.turn));
  if (originals.length !== originalTurns.size || originals.some(line => from && (line.turn < from || line.turn > to)) ||
    marks.some(m => originalTurns.has(m.turn) && ["omitted", "summary"].includes(input.annotations[m.id]))) return;
  return {
    series: "annotation", version, summary: input.summary, originals,
    mentions: mentioned.map(m => m.id), reviewed: marked("omitted").map(m => m.id),
    method: input.method.trim(), length: input.length ? Number(input.length) : undefined,
    ranges: from ? [[from, to]] : undefined,
  };
}
