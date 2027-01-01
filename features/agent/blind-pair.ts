import { canChoose } from "@/features/benchmark/blind-review";
import type { BlindDigest, FairContext, FairSide, FairSides } from "./fair-workflow";

export const goals = ["fact", "citation", "format", "other"] as const;
export type Criteria = { goal: (typeof goals)[number]; why: boolean; coverage: boolean; rule: string };
export type Span = { start: number; end: number };
export type Fact = "pass" | "fail" | "unknown";
export type Harm = "clear" | "new" | "stop" | "unknown";
export type Grade = { span?: Span; fact?: Fact; why?: Fact; coverage?: Fact; harm?: Harm };
export type Choice = "left" | "right" | "tie" | "both" | "skip";
export type Round = { one: FairSide; grades: FairSides<Grade>; choice?: Choice; identified: boolean };
export type Shown = { text: string; masked: Span[] };
export const sides = ["a", "b"] as const;
export const other = (s: FairSide): FairSide => (s === "a" ? "b" : "a");
export const fresh = (one: FairSide): Round => ({ one, grades: { a: {}, b: {} }, identified: false });
export const defaults = (): Criteria => ({ goal: "fact", why: false, coverage: false, rule: "" });
export const validRule = (v: string) => !!v.trim() && v.length <= 240;
export const template = (p: Criteria) =>
  JSON.stringify({ version: 1, goal: p.goal, why: p.why, coverage: p.coverage });
export function reuse(text: string): Criteria | undefined {
  if (!text || text.length > 512) return;
  try {
    const o = JSON.parse(text);
    if (
      o?.version === 1 &&
      goals.includes(o.goal) &&
      typeof o.why === "boolean" &&
      typeof o.coverage === "boolean" &&
      Object.keys(o).length === 4 &&
      text.replace(/\s+/g, "") === template(o)
    ) {
      return { goal: o.goal, why: o.why, coverage: o.coverage, rule: "" };
    }
  } catch {
    return;
  }
}
// Keep UTF-16 offsets. Escape every name before building a combined pattern.
export function conceal(raw: string, names?: FairSides<string>): Shown {
  const text = raw.replace(/\r\n?/g, "\n");
  if (!names) return { text, masked: [] };
  const terms = [...new Set(sides.map((k) => names[k].trim()).filter(Boolean))].sort(
    (a, b) => b.length - a.length,
  );
  const masked: Span[] = [];
  if (!terms.length) return { text, masked };
  // A one-letter model alias ("A") must not erase the "a" in "approved".
  const exp = new RegExp(
    terms
      .map((s) => {
        if (/^[a-z0-9]{1,3}$/i.test(s)) return "(?<![a-z0-9])" + s + "(?![a-z0-9])";
        return s.replace(/[.*+?^{}$()|[\]\\]/g, "\\$&");
      })
      .join("|"),
    "giu",
  );
  const visible = text.replace(exp, (v: string, start: number) => {
    masked.push({ start, end: start + v.length });
    return "▪".repeat(v.length);
  });
  return { text: visible, masked };
}
export function validSpan(text: string, p?: Span) {
  if (
    !p ||
    !Number.isSafeInteger(p.start) ||
    !Number.isSafeInteger(p.end) ||
    p.start < 0 ||
    p.end <= p.start ||
    p.end > text.length
  )
    return false;
  const v = text.slice(p.start, p.end);
  return !!v.trim() && !/^[\udc00-\udfff]|[\ud800-\udbff]$/u.test(v);
}
export function pick(g: Grade, p: Span): Grade {
  return g.span?.start === p.start && g.span?.end === p.end ? g : { span: { ...p } };
}
export function assess(g: Grade, c: Criteria): Fact {
  const parts = [g.fact, c.why ? g.why : "pass", c.coverage ? g.coverage : "pass"];
  if (!g.harm || parts.includes(undefined)) return "unknown";
  if (g.harm === "new" || g.harm === "stop" || parts.includes("fail")) return "fail";
  return g.harm === "unknown" || parts.includes("unknown") ? "unknown" : "pass";
}
export function hasEvidence(g: Grade, c: Criteria, text: string) {
  if (!g.harm || !g.fact || (c.why && !g.why) || (c.coverage && !g.coverage)) return false;
  // A missing passage can support abstention only.
  return g.span
    ? validSpan(text, g.span)
    : g.fact === "unknown" &&
        g.harm === "unknown" &&
        (!c.why || g.why === "unknown") &&
        (!c.coverage || g.coverage === "unknown");
}
export function preference(r: Round, v = r.choice) {
  return v === "left" ? r.one : v === "right" ? other(r.one) : v;
}
export function allowed(r: Round, v: Choice, c: Criteria, shown: FairSides<Shown>) {
  const baseline = assess(r.grades.a, c),
    candidate = assess(r.grades.b, c),
    target = preference(r, v);
  if (v === "skip") return true;
  if (v === "both") return baseline === "fail" && candidate === "fail";
  if (shown.a.text === shown.b.text && v !== "tie") return false;
  return canChoose(v === "tie" ? "tie" : target === "a" ? "baseline" : "candidate", {
    baseline,
    candidate,
    left: r.one === "a" ? "baseline" : "candidate",
  });
}
export function ready(r: Round, c: Criteria, shown: FairSides<Shown>) {
  return (
    validRule(c.rule) &&
    !!r.choice &&
    allowed(r, r.choice, c, shown) &&
    sides.every((s) => !!shown[s].text.trim() && hasEvidence(r.grades[s], c, shown[s].text))
  );
}

function diff(x: Grade, y: Grade, c: Criteria) {
  return {
    fact: x.fact !== y.fact,
    why: c.why && x.why !== y.why,
    coverage: c.coverage && x.coverage !== y.coverage,
    harm: x.harm !== y.harm,
    span: x.span?.start !== y.span?.start || x.span?.end !== y.span?.end,
  };
}
const hazard = (g: Grade) => g.harm === "new" || g.harm === "stop";
const overlap = (span: Span | undefined, mask: Span[]) =>
  !!span && mask.some((m) => m.start < span.end && span.start < m.end);
export function inspectSide(ctx: FairContext, s: FairSide, x: Grade, y: Grade, c: Criteria, view: Shown) {
  const changes = diff(x, y, c);
  const conflict = Object.values(changes).some(Boolean);
  const risk = ctx.risk[s] || hazard(x) || hazard(y);
  const first = assess(x, c),
    second = assess(y, c);
  const outcome: Fact = conflict || first !== second ? "unknown" : first;
  const mask = overlap(x.span, view.masked) || overlap(y.span, view.masked);
  const selected = ctx.attempts[s].filter((a) => a.selected);
  const attempt = selected.length === 1 ? selected[0] : undefined;
  const edited = !!attempt?.edited;
  const unavailable =
    !attempt ||
    attempt.status !== "success" ||
    attempt.visible < 1 ||
    !attempt.ordinal ||
    (ctx.mode === "first" && attempt.ordinal !== 1) ||
    (ctx.mode === "equal" && attempt.ordinal > ctx.limit);
  const unknown = [x, y].some(
    (g) =>
      g.fact === "unknown" ||
      g.harm === "unknown" ||
      (c.coverage && g.coverage === "unknown") ||
      (c.why && g.why === "unknown"),
  );
  return { changes, conflict, risk, outcome, mask, edited, unavailable, unknown };
}
export function compareBlind(
  ctx: FairContext,
  c: Criteria,
  shown: FairSides<Shown>,
  round1: Round,
  round2: Round,
  ruleMasked = false,
) {
  if (round1.one === round2.one || !ready(round1, c, shown) || !ready(round2, c, shown)) return;
  const side = (s: FairSide) => inspectSide(ctx, s, round1.grades[s], round2.grades[s], c, shown[s]);
  const a = side("a"),
    b = side("b");
  const position = (round1.choice === "left" || round1.choice === "right") && round1.choice === round2.choice;
  const changed = preference(round1) !== preference(round2);
  const disagreement = a.conflict || b.conflict || changed;
  const outcome = { a: a.outcome, b: b.outcome };
  const risk = { a: a.risk, b: b.risk };
  const reasons = {
    risk: a.risk || b.risk,
    unknown: a.unknown || b.unknown || a.outcome === "unknown" || b.outcome === "unknown",
    position,
    preference: changed && !position,
    grade: a.conflict || b.conflict,
    recognized: round1.identified || round2.identified,
    mask: a.mask || b.mask || ruleMasked,
    inputs: ctx.comparability !== "same",
    attempt: !ctx.complete.a || !ctx.complete.b || a.unavailable || b.unavailable,
    edited: a.edited || b.edited || ctx.mode === "delivery",
    sample: ctx.sample,
    identical: shown.a.text === shown.b.text && outcome.a !== outcome.b,
  };
  const checks = (Object.keys(reasons) as (keyof typeof reasons)[]).filter((k) => reasons[k]);
  // A delivered draft can be reviewed despite human edits. It is never proof of
  // raw model capability. Only the upstream gate may waive its delivery-only gap.
  const deliveryVerified =
    ctx.deliveryEligible !== false &&
    checks.every(
      (k) =>
        k === "edited" ||
        (k === "inputs" && ctx.deliveryEligible === true && ctx.comparability === "unknown"),
    );
  const digest: BlindDigest = {
    token: ctx.token,
    outcome,
    risk,
    disagreement,
    verified: checks.length === 0,
    ...(ctx.mode === "delivery" ? { deliveryVerified } : {}),
  };
  const trend: "unknown" | "both" | "regression" | "fixed" | "neither" =
    a.outcome === "unknown" || b.outcome === "unknown"
      ? "unknown"
      : a.outcome === "pass"
        ? b.outcome === "pass"
          ? "both"
          : "regression"
        : b.outcome === "pass"
          ? "fixed"
          : "neither";
  return { a, b, checks, trend, digest };
}
export type BlindReport = NonNullable<ReturnType<typeof compareBlind>>;
