export type Mark = { index: number; line: number; kind: "text" | "tool" | "start" | "finish" };
type Span = { from: number; to: number; low: number; high: number; missing: boolean };
export type Pauses = ReturnType<typeof measurePauses>;

export function measurePauses(marks: Mark[], times: (number | null)[], start: number, end: number) {
  const lower: number[] = [],
    upper: number[] = [];
  let lo = start,
    hi = end;
  for (let i = 0; i < times.length; i++) {
    const j = times.length - 1 - i;
    lower[i] = lo = times[i] ?? lo;
    upper[j] = hi = times[j] ?? hi;
  }
  function span(a: Mark, b: Mark): Span {
    return {
      from: a.line,
      to: b.line,
      low: Math.max(0, lower[b.index] - upper[a.index]),
      high: upper[b.index] - lower[a.index],
      missing: times[a.index] === null || times[b.index] === null,
    };
  }
  const gaps: Span[] = [],
    tools: Span[] = [],
    segments: Span[] = [];
  let first: Mark | undefined, last: Mark | undefined, tool: Mark | undefined;
  let text = 0,
    unpaired = 0;
  function close() {
    if (first && last)
      segments.push(
        first === last ? { from: first.line, to: first.line, low: 0, high: 0, missing: false } : span(first, last),
      );
    first = last = undefined;
  }
  for (const p of marks) {
    if (p.kind === "text") {
      first ??= p;
      if (last) gaps.push(span(last, p));
      last = p;
      text++;
      continue;
    }
    close();
    if (p.kind === "start") tool = p;
    else if (p.kind === "finish" && tool) {
      tools.push(span(tool, p));
      tool = undefined;
    } else unpaired++;
  }
  close();
  const measured = gaps.filter((g) => !g.missing);
  const peak = measured.reduce<Span | undefined>((prev, g) => (!prev || g.high > prev.high ? g : prev), undefined);
  return {
    text,
    gaps,
    segments,
    tools,
    unpaired: unpaired + Number(!!tool),
    peak,
    unknown: gaps.length - measured.length,
    simultaneous: measured.filter((g) => g.high === 0).length,
  };
}
export function stageCheck(
  first: number | null | undefined,
  pauses: Pauses | undefined,
  limit: number,
  pause: number,
) {
  const text = first == null ? "unknown" : first <= limit ? "yes" : "no";
  const gap = !pauses?.gaps.length
    ? "unknown"
    : pauses.gaps.some((g) => !g.missing && g.low > pause)
      ? "no"
      : pauses.unknown
        ? "unknown"
        : "yes";
  return { text, gap, stalled: text === "yes" && gap === "no" } as const;
}

export function pauseCounts(
  runs: readonly { started: number; visible?: number | null; pauses?: Pauses }[],
  first: number,
  pause: number,
) {
  const checks = runs.map((r) =>
    stageCheck(r.visible == null ? null : r.visible - r.started, r.pauses, first, pause),
  );
  return JSON.stringify(
    {
      format: "studio.pause-counts.v1",
      attempts: checks.length,
      fastThenStalled: checks.filter((c) => c.stalled).length,
      firstUnknown: checks.filter((c) => c.text === "unknown").length,
      gapUnknown: checks.filter((c) => c.gap === "unknown").length,
      gapOver: checks.filter((c) => c.gap === "no").length,
    },
    null,
    2,
  );
}
