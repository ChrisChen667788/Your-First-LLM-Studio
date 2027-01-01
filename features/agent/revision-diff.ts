import { z } from "zod";
import { documentParts, visibleText, type Region } from "./adoption-match-parts";
import { mappedCells, revisionTable } from "./revision-diff-table";

const index = z.int().min(0).max(511);
const positions = z
  .array(index)
  .min(1)
  .max(64)
  .refine((v) => v.every((p, i) => !i || p > v[i - 1]));
const group = z.strictObject({ from: positions, to: positions });
const mapping = z
  .strictObject({
    from: index,
    to: index,
    key: z.int().min(0).max(63),
    columns: z.array(z.int().min(-1).max(63)).min(2).max(64),
  })
  .refine(
    ({ key, columns }) => columns[key] >= 0 && columns.every((v, i) => v === -1 || columns.indexOf(v) === i),
  );
export const diffOptionsSchema = z
  .strictObject({
    tables: z.array(mapping).max(512).optional(),
    groups: z.array(group).max(512).optional(),
  })
  .refine((options) =>
    (["from", "to"] as const).every((side) => {
      const used = [
        ...(options.groups ?? []).flatMap((g) => g[side]),
        ...(options.tables ?? []).map((m) => m[side]),
      ];
      return new Set(used).size === used.length;
    }),
  );
export type DiffOptions = z.infer<typeof diffOptionsSchema>;
export type Delta = {
  id: string;
  kind: "same" | "changed" | "added" | "removed" | "uncertain";
  safe: boolean;
  before?: string;
  after?: string;
  beforeParts: number[];
  afterParts: number[];
  moved?: boolean;
  table?: { from: number; to: number };
  beforeRow?: number;
  afterRow?: number;
  beforeColumn?: number;
  afterColumn?: number;
  oldName?: string;
  name?: string;
  object?: string;
  unit?: boolean;
  unitValues?: (string | undefined)[][];
  renamed?: boolean;
  manual?: boolean;
};

function indexParts(parts: Region[], formatted = false) {
  const byText = new Map<string, number[]>();
  for (const [i, p] of parts.entries()) {
    const text = formatted && canGroup(p) ? visibleText(p.text) : p.text;
    const indexes = byText.get(text) ?? [];
    indexes.push(i);
    byText.set(text, indexes);
  }
  return byText;
}

// A nearby qualification, or a different section, can change the meaning
// of even a byte-identical clause. Do not inherit its earlier review.
const qualifier =
  /[不无無未否如若禁僅仅除限需須须]|不能|不得|場合|ない|不可|なら|않|없|금지|경우|오직|\b(?:if|unless|not|no|never|must|only|except|without|when|requires?|cannot|provided|until|before|after|excluding|[a-z]+n['’]t)\b|[：:]\s*$/iu;
function contexts(parts: Region[], index: Map<string, number[]>) {
  const headings: string[] = [];
  let condition = "";
  return parts.map((p, i) => {
    if (p.kind === "heading") {
      const depth = p.text.trim().match(/^#+/)![0].length;
      while (headings.length < depth - 1) headings.push("");
      headings.length = depth - 1;
      headings.push(p.text);
      condition = "";
    }
    const next = parts[i + 1];
    const boundary =
      next && next.kind !== "heading" && next.kind !== "table" && qualifier.test(next.text) ? next.text : "";
    const result = {
      headings: headings.slice(),
      condition,
      boundary,
      ambiguous: headings.some((s) => (index.get(s)?.length ?? 0) > 1),
    };
    if (p.kind !== "heading" && p.kind !== "table" && qualifier.test(p.text)) condition = p.text;
    return result;
  });
}
function join(parts: Region[], indexes: number[]) {
  return indexes.length ? indexes.map((i) => parts[i].text).join("\n\n") : undefined;
}
function canGroup(p?: Region) {
  return p?.kind === "list" || p?.kind === "paragraph";
}

// Only infer a split when one paragraph has exactly one verbatim list
// equivalent. Non-verbatim and non-contiguous ranges can be linked manually.
function splits(
  parts: Region[],
  free: Set<number>,
  other: Region[],
  available: Set<number>,
  link: (one: number, many: number[]) => void,
) {
  const targets = new Map<string, number[]>();
  for (const i of free)
    if (parts[i].kind === "paragraph") {
      const s = visibleText(parts[i].text);
      targets.set(s, targets.has(s) ? [] : [i]);
    }
  if (!targets.size) return;
  const matches = new Map<number, number[]>();
  for (const j of available) {
    if (other[j].kind !== "list") continue;
    const range: number[] = [],
      text: string[] = [];
    for (let k = j; k < j + 16 && available.has(k) && other[k].kind === "list"; k++) {
      range.push(k);
      text.push(visibleText(other[k].text));
      if (k === j) continue;
      for (const s of new Set([text.join(" "), text.join("")])) {
        const i = targets.get(s)?.[0];
        if (i !== undefined) matches.set(i, matches.has(i) ? [] : range.slice());
      }
    }
  }
  for (const [i, range] of matches) if (range.length && range.every((p) => available.has(p))) link(i, range);
}

export function diffDrafts(before: string, after: string, options?: DiffOptions): Delta[] {
  const { tables = [], groups = [] } = diffOptionsSchema.parse(options ?? {});
  const a = documentParts(before),
    b = documentParts(after);
  const ai = indexParts(a),
    bi = indexParts(b),
    ac = contexts(a, ai),
    bc = contexts(b, bi);
  const left = new Set(a.keys()),
    right = new Set(b.keys());
  const normalizedA = indexParts(a, true),
    normalizedB = indexParts(b, true);
  const scope = (i: number, j: number) => {
    const x = ac[i],
      y = bc[j];
    return (
      !x.ambiguous &&
      !y.ambiguous &&
      x.condition === y.condition &&
      x.boundary === y.boundary &&
      x.headings.length === y.headings.length &&
      x.headings.every((h, k) => h === y.headings[k])
    );
  };
  const deltas: Delta[] = [];
  function add(d: Delta) {
    if (deltas.length >= 8192) throw Error("parts");
    deltas.push(d);
  }
  function pair(from: number[], to: number[], manual = false, ambiguous = false) {
    const i = from[0],
      j = to[0];
    from.forEach((n) => left.delete(n));
    to.forEach((n) => right.delete(n));
    const before = join(a, from),
      after = join(b, to);
    const table =
      from.length && to.length && a[i].kind === "table" && b[j].kind === "table"
        ? { from: i, to: j }
        : undefined;
    const repeated =
      (i !== undefined &&
        (normalizedA.get(canGroup(a[i]) ? visibleText(a[i].text) : a[i].text)?.length ?? 0) > 1) ||
      (j !== undefined &&
        (normalizedB.get(canGroup(b[j]) ? visibleText(b[j].text) : b[j].text)?.length ?? 0) > 1);
    const moved = !!(from.length && to.length && i !== j);
    const sameScope = !!(from.length && to.length && scope(i, j));
    const kind =
      table || ambiguous || (!manual && repeated)
        ? "uncertain"
        : !from.length
          ? "added"
          : !to.length
            ? "removed"
            : before !== after
              ? "changed"
              : sameScope
                ? "same"
                : "uncertain";
    add({
      id: `p${i ?? -1}.${j ?? -1}`,
      before,
      after,
      beforeParts: from,
      afterParts: to,
      manual,
      moved,
      kind,
      table,
      safe: kind === "same" && !manual && sameScope && from.length === 1 && to.length === 1,
    });
  }
  for (const g of groups) {
    if (!g.from.every((i) => canGroup(a[i])) || !g.to.every((i) => canGroup(b[i]))) throw Error("group");
    pair(g.from, g.to, true);
  }
  for (const m of tables) {
    if (a[m.from]?.kind !== "table" || b[m.to]?.kind !== "table") throw Error("mapping");
    const prev = revisionTable(a[m.from].text),
      next = revisionTable(b[m.to].text);
    if (!prev || !next) throw Error("mapping");
    left.delete(m.from);
    right.delete(m.to);
    const unique = ai.get(a[m.from].text)?.length === 1 && bi.get(b[m.to].text)?.length === 1;
    const cells = mappedCells(prev, next, m, unique && scope(m.from, m.to));
    // Leave room for all unmatched paragraphs. Never quietly drop the last rows.
    if (!cells.length || deltas.length + cells.length > 8192 - a.length - b.length) pair([m.from], [m.to]);
    else for (const d of cells) add(d);
  }
  for (const i of left) {
    const j = bi.get(a[i].text)?.find((n) => right.has(n));
    if (j !== undefined) pair([i], [j]);
  }
  // Formatting can help find the source, but never makes a passage safe.
  for (const i of left)
    if (canGroup(a[i])) {
      const text = visibleText(a[i].text);
      const j = normalizedB.get(text)?.find((n) => right.has(n) && canGroup(b[n]));
      if (j !== undefined) pair([i], [j]);
    }
  const at = [...left].filter((n) => a[n].kind === "table"),
    bt = [...right].filter((n) => b[n].kind === "table");
  for (let t = 0; t < Math.max(at.length, bt.length); t++)
    pair(t < at.length ? [at[t]] : [], t < bt.length ? [bt[t]] : []);
  splits(a, left, b, right, (one, many) => pair([one], many));
  splits(b, right, a, left, (one, many) => pair(many, [one]));

  // Align only within the same gap between already paired ranges. A deletion
  // above a known paragraph and an addition below it must stay separate.
  function gaps(length: number, side: "beforeParts" | "afterParts") {
    const anchors = new Map<number, string>();
    for (const d of deltas)
      if (d.beforeParts.length && d.afterParts.length) for (const k of d[side]) anchors.set(k, d.id);
    const ids: string[] = [];
    let prev = "",
      next = "";
    for (let p = 0; p < length; p++) {
      ids[p] = prev;
      prev = anchors.get(p) ?? prev;
    }
    for (let p = length - 1; p >= 0; p--) {
      ids[p] += "/" + next;
      next = anchors.get(p) ?? next;
    }
    return ids;
  }
  const oldGap = gaps(a.length, "beforeParts"),
    newGap = gaps(b.length, "afterParts");
  for (const i of left) {
    const j = [...right].find(
      (k) => oldGap[i] === newGap[k] && (a[i].kind === b[k].kind || (canGroup(a[i]) && canGroup(b[k]))),
    );
    pair([i], j === undefined ? [] : [j]);
  }
  for (const j of right) pair([], [j]);
  return deltas.sort((x, y) => (x.beforeParts[0] ?? x.afterParts[0]) - (y.beforeParts[0] ?? y.afterParts[0]));
}
