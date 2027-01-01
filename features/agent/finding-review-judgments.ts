import type { Entry, Mark } from "./finding-types";

export const ratings = ["absent", "pass", "fail", "unknown", "error"] as const;
export type Rating = (typeof ratings)[number];
export type Human = Exclude<Rating, "error">;
export type Opinion = {
  human: Human;
  outside: Rating;
  citation: string;
  reverse: Rating;
  second: string;
  corrected: string;
  reason: string;
};
export const noOpinion = (): Opinion => ({
  human: "absent",
  outside: "absent",
  citation: "",
  reverse: "absent",
  second: "",
  corrected: "",
  reason: "",
});

// These handles only live in the current review. They are not portable work IDs.
export function address(id: string, e: Entry) {
  return JSON.stringify([id, e.work, e.model, e.side, e.round, e.branch, e.revision]);
}

export function pointer(id: string, e: Entry, m: Mark) {
  return JSON.stringify([address(id, e), m.id, m.start, m.end, m.region, m.use, m.layer]);
}

export function citationStatus(
  id: string,
  e: Entry,
  ref: string,
): "uncited" | "misplaced" | "illustration" | "bound" {
  if (!ref) return "uncited";
  const found = e.sheet.marks.filter((m) => pointer(id, e, m) === ref);
  if (found.length !== 1) return "misplaced";
  const m = found[0];
  const region = e.sheet.regions.find((r) => r.id === m.region);
  if (
    !region ||
    m.start < region.start ||
    m.end > region.end ||
    m.end <= m.start ||
    !Number.isInteger(m.start) ||
    !Number.isInteger(m.end) ||
    m.start < 0 ||
    m.end > e.raw.length ||
    !e.raw.slice(m.start, m.end).trim()
  )
    return "misplaced";
  if (m.use === "example" || m.use === "unknown" || m.status === "placeholder") return "illustration";
  return "bound";
}

function checked(id: string, e: Entry, grade: Rating, ref: string) {
  if (grade !== "pass" && grade !== "fail") return grade;
  const c = citationStatus(id, e, ref);
  return c === "bound" ? grade : c;
}
const definite = (v: string): v is "pass" | "fail" => v === "pass" || v === "fail";

export function judgeOpinion(id: string, e: Entry, v: Opinion = noOpinion()) {
  // Keep the original attribution even after a correction. A replacement needs
  // both an explicit reason and a valid new anchor within this same answer.
  const original = checked(id, e, v.outside, v.citation);
  const first = !v.corrected
    ? original
    : !v.reason.trim()
      ? "explain"
      : checked(id, e, v.outside, v.corrected);
  const second = checked(id, e, v.reverse, v.second);
  const disagree = definite(v.human) && [first, second].some((o) => definite(o) && o !== v.human);
  const unstable = definite(first) && definite(second) && first !== second;
  const accepted =
    definite(first) && first === second && !disagree && v.human !== "unknown" ? first : undefined;
  const active = v.outside !== "absent" || v.reverse !== "absent";
  const hold = (active && !accepted) || v.human === "unknown";
  return { original, first, second, disagree, unstable, accepted, hold, human: v.human } as const;
}

export type CitationState = ReturnType<typeof judgeOpinion>["first"];

export function disagreements(judgments: ReturnType<typeof judgeOpinion>[]) {
  const count = (f: (j: ReturnType<typeof judgeOpinion>) => boolean) => judgments.filter(f).length;
  const has = (k: CitationState) => count((j) => j.first === k || j.second === k);
  return {
    rejected: count((j) => j.disagree),
    unclear: count((j) => j.human === "unknown" || j.first === "unknown" || j.second === "unknown"),
    failed: has("error"),
    uncited: has("uncited"),
    invalid: count((j) =>
      [j.first, j.second].some((v) => v === "misplaced" || v === "illustration" || v === "explain"),
    ),
    unstable: count((j) => j.unstable),
    pending: count((j) => j.hold),
  };
}
