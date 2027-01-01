// Plan only with opaque obligations, never with answer or request text.
export type Step = {
  id: string;
  page: string;
  covers: string[];
  requires: string[];
  extra: string[];
};
export type Route = { steps: Step[]; extra: string[]; switches: number; remaining: string[] };
export function delta(needed: string[], granted: ReadonlySet<string>) {
  return [...new Set(needed.filter((k) => !granted.has(k)))].sort();
}
const subset = (a: string[], b: string[]) => a.every((k) => b.includes(k));
function better(a: Route, b: Route) {
  if (!subset(a.remaining, b.remaining)) return false;
  if (a.remaining.length !== b.remaining.length) return true;
  if (!subset(a.extra, b.extra)) return false;
  if (a.extra.length !== b.extra.length) return true;
  return a.switches !== b.switches ? a.switches < b.switches : a.steps.length < b.steps.length;
}
export function routes(
  required: string[],
  available: Step[],
  page: string,
  options: { local?: boolean; skip?: string[]; bound?: number; granted?: string[] } = {},
) {
  const needs = [...new Set(required)],
    granted = new Set(options.granted);
  const actions = available
    .map((a) => ({ ...a, extra: delta(a.extra, granted) }))
    .filter((a) => !(options.local && a.extra.length) && !options.skip?.includes(a.id));
  const best: Route[] = [];
  const limit = options.bound ?? 3000;
  let visited = 0,
    bounded = false,
    cycle = false;
  const keep = (r: Route) => {
    if (best.some((b) => better(b, r))) return;
    for (let i = best.length - 1; i >= 0; i--) if (better(r, best[i])) best.splice(i, 1);
    if (
      !best.some(
        (b) =>
          b.steps[0]?.id === r.steps[0]?.id &&
          b.extra.join("|") === r.extra.join("|") &&
          b.remaining.join("|") === r.remaining.join("|"),
      )
    )
      best.push(r);
  };
  const explore = (r: Route, at: string) => {
    if (++visited > limit || (r.steps.length >= 20 && r.remaining.length)) {
      bounded = true;
      keep(r);
      return;
    }
    if (!r.remaining.length) {
      keep(r);
      return;
    }
    const active = actions.filter((a) => a.covers.some((k) => r.remaining.includes(k)));
    const ready = active.filter((a) => !a.requires.some((k) => r.remaining.includes(k)));
    if (!ready.length) {
      if (active.length) cycle = true;
      keep(r);
      return;
    }
    ready.sort(
      (a, b) =>
        delta(a.extra, new Set(r.extra)).length - delta(b.extra, new Set(r.extra)).length ||
        Number(b.page === at) - Number(a.page === at) ||
        b.covers.length - a.covers.length,
    );
    for (const step of ready) {
      explore(
        {
          steps: [...r.steps, step],
          remaining: r.remaining.filter((k) => !step.covers.includes(k)),
          extra: [...new Set([...r.extra, ...step.extra])].sort(),
          switches: r.switches + Number(step.page !== at),
        },
        step.page,
      );
      if (bounded) break;
    }
  };
  explore({ steps: [], extra: [], switches: 0, remaining: needs }, page);
  return { best, cycle, bounded, visited };
}
export const diff = (before: string[], after: string[]) => ({
  resolved: before.filter((k) => !after.includes(k)),
  added: after.filter((k) => !before.includes(k)),
});
export function preview(item: Step, open: string[], steps: Step[]) {
  const affected = item.covers.filter((k) => open.includes(k));
  const remains = open.filter((k) => !affected.includes(k));
  const downstream = [
    ...new Set(
      steps
        .filter((s) => s.requires.some((k) => affected.includes(k)))
        .flatMap((s) => s.covers)
        .filter((k) => remains.includes(k)),
    ),
  ];
  return { affected, remains, downstream };
}
