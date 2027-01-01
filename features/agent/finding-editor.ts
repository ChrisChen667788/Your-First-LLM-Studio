import { blankFields, emptySheet, type Mark, type Region, type Sheet } from "./finding-types";
import type { Span } from "./finding-editor-map";
export const regionLimit = 64;
export const markLimit = 128;
export function replaceCopy(sheet: Sheet, copy?: string): Sheet {
  return sheet.copy === copy ? sheet : { ...emptySheet(), copy };
}
function valid(raw: string, span: Span) {
  const { start, end } = span;
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start || end > raw.length)
    return false;
  const text = raw.slice(start, end);
  return (
    !!text.trim() &&
    !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(text)
  );
}
export function addRegion(
  raw: string,
  sheet: Sheet,
  span: Span,
  kind: Region["kind"],
  id: string,
): Sheet | undefined {
  if (
    !id ||
    sheet.regions.length >= regionLimit ||
    !valid(raw, span) ||
    sheet.regions.some((r) => r.id === id || (r.start < span.end && r.end > span.start))
  )
    return;
  return { ...sheet, regions: [...sheet.regions, { id, start: span.start, end: span.end, kind }] };
}
export function addMark(
  raw: string,
  sheet: Sheet,
  region: string,
  span: Span,
  id: string,
): Sheet | undefined {
  const area = sheet.regions.find((r) => r.id === region);
  if (
    !area ||
    !id ||
    sheet.marks.length >= markLimit ||
    !valid(raw, span) ||
    span.start < area.start ||
    span.end > area.end ||
    sheet.marks.some((m) => m.id === id || (m.start === span.start && m.end === span.end))
  )
    return;
  return {
    ...sheet,
    marks: [
      ...sheet.marks,
      {
        ...blankFields,
        id,
        region,
        start: span.start,
        end: span.end,
        layer: "model",
        use: "unknown",
        polarity: "unknown",
      },
    ],
  };
}
function detach(m: Mark, ids: Set<string>): Mark {
  if (![m.replaces, m.links, m.parent].some((id) => id && ids.has(id))) return m;
  return {
    ...m,
    replaces: m.replaces && ids.has(m.replaces) ? undefined : m.replaces,
    links: m.links && ids.has(m.links) ? undefined : m.links,
    parent: m.parent && ids.has(m.parent) ? undefined : m.parent,
  };
}
export function remove(sheet: Sheet, region: string, mark?: string): Sheet {
  const ids = new Set(
    sheet.marks.filter((m) => m.region === region && (!mark || m.id === mark)).map((m) => m.id),
  );
  const regions = mark ? sheet.regions : sheet.regions.filter((r) => r.id !== region);
  return {
    ...sheet,
    regions,
    marks: sheet.marks.filter((m) => !ids.has(m.id)).map((m) => detach(m, ids)),
    final: region === sheet.final && !mark ? undefined : sheet.final,
  };
}
export function corrections(sheet: Sheet, mark: Mark) {
  return sheet.marks.filter((m) => m.id !== mark.id && m.end <= mark.start && m.layer === "model");
}
export function labelMark(
  sheet: Sheet,
  id: string,
  patch: Partial<Pick<Mark, "layer" | "polarity" | "use" | "replaces">>,
): Sheet {
  const prior = sheet.marks.find((m) => m.id === id);
  if (!prior) return sheet;
  const next = { ...prior, ...patch };
  const retagged = next.layer !== prior.layer || next.use !== prior.use || next.polarity !== prior.polarity;
  if (retagged) {
    // A previous decision and host verification apply to one exact interpretation.
    delete next.receipt;
    delete next.chosen;
    delete next.replaces;
    delete next.question;
    delete next.condition;
    delete next.status;
  }
  if (
    next.replaces &&
    (next.use !== "correction" ||
      next.layer !== "model" ||
      next.polarity !== "affirm" ||
      !corrections(sheet, next).some((m) => m.id === next.replaces))
  )
    delete next.replaces;
  const ids = new Set([id]);
  return { ...sheet, marks: sheet.marks.map((m) => (m.id === id ? next : retagged ? detach(m, ids) : m)) };
}
export function context(raw: string, region: Region, mark: Span) {
  if (!valid(raw, region) || !valid(raw, mark) || mark.start < region.start || mark.end > region.end) return;
  const head = raw
    .slice(region.start, mark.start)
    .split(/[\n\r。？！!?]/u)
    .at(-1)!;
  const tail = raw.slice(mark.end, region.end).split(/[\n\r。？！!?]/u, 1)[0];
  const before = Array.from(head).slice(-128).join("");
  const after = Array.from(tail).slice(0, 128).join("");
  return { before, text: raw.slice(mark.start, mark.end), after };
}
