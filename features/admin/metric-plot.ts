export type MetricPoint = { timestamp: string; value: number | null };
export type PlotSeries = {
  label: string;
  values: MetricPoint[];
  tone: "cyan" | "amber" | "emerald" | "violet";
};

// Join timestamp buckets, never array offsets. Null and missing observations break the stroke.
export function metricPlot(lines: PlotSeries[], percentage: boolean) {
  const times = new Set<number>();
  let max = percentage ? 100 : 1;
  const datasets = lines.map(({ values }) => {
    const points = new Map<number, number | null>();
    for (const { timestamp, value } of values) {
      const time = Date.parse(timestamp);
      if (!Number.isFinite(time)) continue;
      times.add(time);
      const sample = value != null && Number.isFinite(value) ? value : null;
      if (sample != null) max = Math.max(max, sample);
      points.set(time, sample);
    }
    return points;
  });
  const stamps = [...times].sort((a, b) => a - b);
  const last = stamps.length - 1;
  const x = stamps.map((t) => (last > 0 ? ((t - stamps[0]) / (stamps[last] - stamps[0])) * 100 : 50));
  const tracks = datasets.map((points, index) => {
    const values = stamps.map((t) => points.get(t) ?? null);
    const heights = values.map((v) => (v === null ? null : 100 - (v * 100) / max));
    const segments: string[] = [];
    const area: string[] = [];
    let start = 0;
    let left = 0;
    const close = () => {
      if (segments.length > start + 1) area.push(segments.slice(start).join(" "), "V100H" + left + "Z");
    };
    let interrupted = true;
    heights.forEach((y, i) => {
      if (y === null) {
        interrupted = true;
        return;
      }
      // Chart the actual points; an isolated reading still needs a visible mark.
      const move = interrupted || stamps[i] - stamps[i - 1] > 60000;
      if (move) {
        close();
        start = segments.length;
        left = x[i];
      }
      segments.push((move ? "M" : "L") + x[i] + "," + y + (move ? "l0 0" : ""));
      interrupted = false;
    });
    close();
    return { ...lines[index], path: segments.join(" "), area: area.join(" "), values, heights };
  });
  return { stamps, tracks, x, max, last, hasData: tracks.some((t) => t.path) };
}

export function nearestMetricIndex(x: number[], cursor: number) {
  let lo = 0,
    hi = x.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (x[mid] < cursor) lo = mid + 1;
    else hi = mid;
  }
  return lo > 0 && cursor - x[lo - 1] < x[lo] - cursor ? lo - 1 : lo;
}
