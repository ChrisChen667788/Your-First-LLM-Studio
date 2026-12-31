import {
  alignTable,
  mappedText,
  documentParts,
  visibleText,
  type Region,
  type GridDiff,
} from "./adoption-match-parts";
import type { Source } from "./adoption-types";
export { alignTable, documentParts, visibleText } from "./adoption-match-parts";
type Kind = "exact" | "excerpt" | "reordered" | "partial" | "weak" | "none";
type Difference = { from: string[]; to: string[] };
type Position = { start: number; end: number };
export type Comparison = {
  kind: Kind;
  score: number;
  conflict: boolean;
  ambiguous: boolean;
  evidence: string;
  comparable: string;
  positions: Position[];
  changes: Difference;
  table?: GridDiff;
};

function grams(raw: string) {
  // Count each adjacent pair at most once. Never derive character ownership
  // from a score. Keep the original combining marks and direction controls.
  const chars = Array.from(raw);
  const result = new Set<string>();
  if (chars.length === 1) result.add(chars[0]);
  for (let i = 1; i < chars.length; i++) result.add(chars[i - 1] + chars[i]);
  return result;
}
function similarity(a: Set<string>, b: Set<string>) {
  let n = 0;
  for (const g of a) if (b.has(g)) n++;
  return (n * 2) / (a.size + b.size || 1);
}
function weak(raw: string) {
  return /^(?:#{1,6}\s|备注[：:]?$|備註[：:]?$|此致|敬礼|敬禮|谢谢|謝謝|免责声明|免責聲明|仅供参考|僅供參考|机密|機密|本[文郵邮]件|よろしく|本資料|免責|以上です|감사합니다|면책|best regards|regards\b|thank you\b|sincerely|disclaimer\b|confidential\b|sent from\b|this (?:email|message)\b)/iu.test(
    raw.trim(),
  );
}
export function businessTokens(s: string) {
  return (
    s.match(
      /[+\-−＋－]?[¥￥$€£₩]?\p{N}+(?:[.,:/，．\-‐－年月日]\p{N}+)*(?:[ \t]?(?:亿元|萬元|万元|千元|元|円|日|年|月|件|人|个|個|台|kg|㎏|g|ms|秒|分|小时|小時|万|萬|吨|噸|m[lL]|[kKmMgGtT][bB]|[a-zA-Zａ-ｚＡ-Ｚ]+|[%％℃°원개명]))?|[¥￥$€£₩%％<>≤≥≠=]|若|除外|不超过|不超過|不得|禁止|除非|如果|否则|否則|只有|至少|至多|必须|必須|不|未|无|無|否|仅|僅|可否|ない|ません|場合|以上|以下|未満|なら|まで|않|없|이상|이하|경우|금지|안\s|못\s|미만|\b(?:unless|if|only|except|when|not|no|never|without|at least|at most|must|may|can't|won't|don't|shouldn't|isn't|cannot|USD|EUR|GBP|CNY|JPY|KRW)\b/giu,
    ) ?? []
  );
}
function minus(a: string[], b: string[]) {
  const counts = new Map<string, number>();
  for (const v of b) counts.set(v, (counts.get(v) ?? 0) + 1);
  return a.filter((v) => {
    const n = counts.get(v) ?? 0;
    if (!n) return true;
    counts.set(v, n - 1);
    return false;
  });
}
function delta(a: string, b: string) {
  const left = businessTokens(a),
    right = businessTokens(b);
  const from = minus(left, right),
    to = minus(right, left);
  // Equal multisets can still hide a value swap between two recipients.
  if (!from.length && !to.length && left.some((v, i) => v !== right[i])) return { from: left, to: right };
  return { from, to };
}
function positions(regions: Region[], comparable: string) {
  const matches: Position[] = [];
  for (const p of regions) {
    const { result, positions } = mappedText(p.text);
    let i = result.indexOf(comparable);
    // Even overlapping copies count as ambiguous; cap expansion of many identical phrases.
    while (i >= 0 && matches.length < 512) {
      matches.push({ start: p.start + positions[i], end: p.start + positions[i + comparable.length - 1] + 1 });
      i = result.indexOf(comparable, i + 1);
    }
    if (matches.length >= 512) break;
  }
  return matches;
}
function order(a: string, b: string) {
  const lines = (v: string) =>
    v
      .split(/\r\n?|\n/)
      .map(visibleText)
      .filter(Boolean)
      .sort();
  const first = lines(a),
    second = lines(b);
  return first.length > 1 && first.length === second.length && first.every((v, i) => v === second[i]);
}
const none = (): Comparison => ({
  kind: "none",
  score: 0,
  conflict: false,
  ambiguous: false,
  evidence: "",
  comparable: "",
  positions: [],
  changes: { from: [], to: [] },
});
export function compareText(answer: string, final: string): Comparison {
  const regions = documentParts(answer),
    target = documentParts(final);
  if (!regions.length || !target.length) return none();
  const clean = target.map((x) => x.text).join("\n"),
    comparable = visibleText(clean);
  if (!comparable) return none();
  const all = regions.map((p) => p.text).join("\n"),
    a = visibleText(all);
  const tokens = grams(comparable);
  let best = regions[0],
    score = -1;
  const grid = target.length === 1 && target[0].kind === "table";
  let table: GridDiff | undefined;
  for (const p of regions) {
    const candidate = grid && p.kind === "table" ? alignTable(p.text, clean) : undefined;
    const text = visibleText(p.text);
    const rank = candidate?.aligned
      ? candidate.changes.length
        ? 0.98
        : 1
      : text.includes(comparable)
        ? 1
        : similarity(grams(text), tokens);
    if (
      (candidate?.aligned && !table?.aligned) ||
      (!table?.aligned && rank > score) ||
      (candidate?.aligned && rank > score)
    ) {
      score = rank;
      best = p;
      table = candidate;
    }
  }
  const excerpt = positions(regions, comparable);
  const reordered = a !== comparable && order(all, clean);
  const whole = target.length > 1 && (a === comparable || reordered || similarity(grams(a), tokens) >= score);
  const evidence = whole ? all : best.text;
  if (whole) score = similarity(grams(a), tokens);
  const values = visibleText(evidence);
  const support = excerpt.length
    ? excerpt
    : [{ start: whole ? regions[0].start : best.start, end: whole ? regions[regions.length - 1].end : best.end }];
  let kind: Kind =
    values === comparable
      ? a === comparable
        ? "exact"
        : "excerpt"
      : reordered
        ? "reordered"
        : excerpt.length
          ? "excerpt"
          : score > 0
            ? "partial"
            : "none";
  let changes = reordered ? { from: [] as string[], to: [] as string[] } : delta(values, comparable);
  if (grid || (best.kind === "table" && !whole)) {
    table ??= { aligned: false, changes: [] };
    if (table.aligned) {
      kind = table.changes.length ? "partial" : values === comparable ? "exact" : "reordered";
      changes = { from: table.changes.map((c) => c.from), to: table.changes.map((c) => c.to) };
    } else kind = "weak";
  } else if (weak(clean) || weak(evidence) || comparable.length < 3) kind = "weak";
  return {
    kind,
    score: kind === "weak" ? Math.min(0.15, score) : score,
    conflict: !!(changes.from.length || changes.to.length),
    ambiguous: support.length > 1,
    evidence,
    comparable,
    positions: support,
    changes,
    table,
  };
}
export function rankSources(sources: Source[], part: Region) {
  const ranked = sources
    .filter((s) => s.complete && s.text.trim())
    .map((source) => {
      try {
        return { source, match: compareText(source.text, part.text) };
      } catch {
        return { source, match: none() };
      }
    })
    .sort((a, b) => b.match.score - a.match.score);
  // Shared prefixes are not unique attribution evidence. No candidate is selected on rank.
  const repeated = ranked.filter((row) => row.match.kind === "exact" || row.match.kind === "excerpt").length > 1;
  return ranked.map((row) => ({ ...row, shared: repeated && ["exact", "excerpt"].includes(row.match.kind) }));
}
