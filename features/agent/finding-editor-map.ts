// Keep original UTF-16 coordinates. A textarea collapses CRLF before it reports a
// selection. An entity or a surrogate pair cannot be selected a piece at a time.
export type Span = { start: number; end: number };
const punctuation: Record<string, string> = {
  "，": ",",
  "。": ".",
  "；": ";",
  "：": ":",
  "！": "!",
  "？": "?",
  "（": "(",
  "）": ")",
  "［": "[",
  "］": "]",
  "｜": "|",
  "　": " ",
};
const entities: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};
function decode(token: string) {
  if (token.startsWith("&") && token.endsWith(";")) {
    const id = token.slice(1, -1);
    if (id[0] === "#") {
      const n = Number(id.slice(1).replace(/^x/i, "0x"));
      if (n >= 32 && n <= 0x10ffff && (n < 0xd800 || n > 0xdfff)) return String.fromCodePoint(n);
    } else if (Object.hasOwn(entities, id)) return entities[id];
  }
  return token;
}
type Mapping = { text: string; source: Map<number, number>; normalized: Map<number, number> };
function mapText(raw: string, copy: boolean): Mapping {
  let text = "";
  const source = new Map([[0, 0]]);
  const normalized = new Map([[0, 0]]);
  const units = copy ? /\r\n?|\n|&(?:[a-z]{2,6}|#\d{1,8}|#[xX][0-9a-fA-F]{1,6});|[\s\S]/gu : /\r\n?|[\s\S]/gu;
  for (const match of raw.matchAll(units)) {
    const unit = match[0];
    const token = unit.startsWith("\r") ? "\n" : copy ? decode(unit) : unit;
    text += copy ? (punctuation[token] ?? (token === "\u00a0" ? " " : token)) : token;
    const i = (match.index ?? 0) + unit.length;
    source.set(text.length, i);
    normalized.set(i, text.length);
  }
  return { text, source, normalized };
}
function translate(span: Span, positions: Map<number, number>) {
  const start = positions.get(span.start),
    end = positions.get(span.end);
  return start !== undefined && end !== undefined && end > start ? { start, end } : undefined;
}
// Map only complete copies. A search for the selected words could silently
// substitute the first quotation for the later delivery line.
export function correspondence(raw: string, copy?: string) {
  const display = copy ?? raw;
  const area = mapText(display, false);
  const a = copy === undefined ? area : mapText(raw, true);
  const b = copy === undefined ? area : mapText(copy, true);
  const aligned = a.text === b.text;
  function selection(span: Span) {
    if (!aligned) return;
    const inCopy = translate(span, area.source);
    const mid = inCopy && translate(inCopy, b.normalized);
    const inRaw = mid && translate(mid, a.source);
    return inRaw && { ...inRaw, inCopy };
  }
  function highlight(span: Span) {
    if (!aligned) return;
    const mid = translate(span, a.normalized);
    const inCopy = mid && translate(mid, b.source);
    return inCopy && translate(inCopy, area.normalized);
  }
  return { aligned, text: area.text, selection, highlight };
}
export function qualifiers(text: string) {
  const negative =
    /未采用|未採用|不采[用纳]|不採[用納]|未采纳|未採納|不再|尚未|还未|還未|未确认|未確認|并非|並非|不得|不要|不按|不能|拒绝|拒絕|\b(?:not|never|no\s+longer|(?:did|do|does|is|was|has|have)n['’]t)\b|未確定|ない|ません|なかった|取り消|아직|미확정|않|아님|미채택|아닙|안\s*(?:했|함|된)/iu.test(
      text,
    );
  const conditional =
    /如果|假如|若|否则|否則|假设|假設|倘若|\b(?:if|unless|otherwise|suppose|assuming)\b|なら|場合|하면|라면|경우/iu.test(
      text,
    );
  return { negative, conditional };
}

// Read-only text areas can scroll on ArrowLeft/Right without updating the
// selection in Chromium. Keep native copy/select-all, and move by grapheme.
const splitter =
  typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
    : undefined;
export function arrowRange(
  value: string,
  start: number,
  end: number,
  backward: boolean,
  left: boolean,
  extend: boolean,
) {
  const anchor = backward ? end : start;
  const caret = backward ? start : end;
  if (!extend && start !== end) {
    const pos = left ? start : end;
    return [pos, pos, "none"] as const;
  }
  const i = left ? caret - 1 : caret;
  const segment = i >= 0 && i < value.length ? splitter?.segment(value).containing(i) : undefined;
  const hi = value.charCodeAt(i) >= 0xd800 && value.charCodeAt(i) <= 0xdbff;
  const lo = value.charCodeAt(i) >= 0xdc00 && value.charCodeAt(i) <= 0xdfff;
  const next = segment
    ? left
      ? segment.index
      : segment.index + segment.segment.length
    : left
      ? Math.max(0, i - (lo ? 1 : 0))
      : Math.min(value.length, i + (hi ? 2 : 1));
  if (!extend) return [next, next, "none"] as const;
  return next < anchor ? ([next, anchor, "backward"] as const) : ([anchor, next, "forward"] as const);
}
