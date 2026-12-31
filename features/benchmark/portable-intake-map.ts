import type { PortablePlan, PortableSide } from "./portable-types";
import { readLocalDocument } from "./personal-json-document";
import type { MaterialFile, PairRow, Material } from "./portable-intake";
import type { Scope } from "./portable-scope";
import { portableKey } from "./portable-sheet";

export type Choices = Record<string, number>;
export type ReviewLine = PairRow & { target?: number; reason?: string; included: boolean };

export function reviewLines(
  plan: PortablePlan,
  available: number[],
  items: PairRow[],
  choices: Choices,
  skip: string[],
): ReviewLine[] {
  const selected = items.map((item) => item.question ?? choices[item.key]);
  const counts = new Map<number, number>();
  selected.forEach((line, i) => {
    if (line && !items[i].problem && items[i].reply && !skip.includes(items[i].key))
      counts.set(line, (counts.get(line) ?? 0) + 1);
  });
  return items.map((item, i) => {
    const target = selected[i],
      excluded = skip.includes(item.key);
    const reason =
      item.problem ??
      (!target
        ? "unbound"
        : !available.includes(target)
          ? "scope"
          : item.prompt !== undefined && plan.tasks.find((t) => t.line === target)?.prompt !== item.prompt
            ? "prompt"
            : !excluded && counts.get(target)! > 1
              ? "duplicate"
              : undefined);
    return { ...item, target, reason, included: !reason && !excluded && !!item.reply };
  });
}
export function qualityReport(lines: ReviewLine[]) {
  const counts = { selected: 0, skipped: 0, blocked: 0, unknownInput: 0, failures: 0, copies: 0 };
  for (const l of lines) {
    if (l.reason) counts.blocked++;
    else if (l.included) counts.selected++;
    else counts.skipped++;
    if (l.prompt === undefined) counts.unknownInput++;
    counts.failures += l.failures;
    counts.copies += l.copies;
  }
  return JSON.stringify({ format: "studio.match-quality.v1", groups: lines.length, ...counts });
}
export function missingReport(plan: PortablePlan, side: PortableSide, pending: number[], lines: ReviewLine[]) {
  // The only authority for a missing task is the still-open side of the frozen scope.
  // Unconfirmed local previews never cancel a request in the ledger.
  return pending
    .map((n) => {
      const task = plan.tasks.find((t) => t.line === n)!;
      const group = lines.find((l) => l.target === n && l.included) ?? lines.find((l) => l.target === n);
      const reason = group?.reason ?? (group?.included ? "awaiting_confirmation" : group ? "skipped" : "missing");
      return JSON.stringify({ custom_id: task.id, reason });
    })
    .join("\n");
}
const format = "studio.input-map.v2";
async function hash(value: unknown) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (v) =>
    v.toString(16).padStart(2, "0"),
  ).join("");
}
export async function mappingBasis(
  plan: PortablePlan,
  scope: Scope,
  mode: Material,
  files: MaterialFile[],
  items: PairRow[],
) {
  // Separate the file set from the worksheet. Different output may reuse an
  // unchanged input hint, never an earlier model, decision, answer or consent.
  const inputs = await Promise.all(
    items.map(async (r) => ({
      key: r.key,
      ref: await hash([
        r.id ?? null,
        r.prompt ?? null,
        r.inputShape ?? null,
        r.endpoint ?? null,
        r.id || r.prompt ? null : r.key,
      ]),
      known: r.prompt !== undefined,
      signature:
        r.prompt !== undefined && !!r.reply && !r.problem
          ? await hash([r.prompt, r.inputShape ?? null, r.endpoint ?? null])
          : null,
      eligible:
        r.prompt === undefined ? [] : plan.tasks.filter((task) => task.prompt === r.prompt).map((task) => task.line),
      question: r.question,
    })),
  );
  return {
    worksheet: await hash(portableKey(plan)),
    content: await hash([mode, (await Promise.all(files.map((f) => hash(f.text)))).sort()]),
    scope: scope.scope,
    inputs,
  };
}
type Basis = Awaited<ReturnType<typeof mappingBasis>>;
export function saveMapping(basis: Basis, lines: ReviewLine[]) {
  const links = lines.flatMap((l, i) =>
    l.target && l.included
      ? [
          {
            ref: basis.inputs[i].ref,
            line: l.target,
            match: basis.inputs[i].eligible.length === 1 ? basis.inputs[i].signature : null,
          },
        ]
      : [],
  );
  if (!links.length) throw Error("blank");
  return JSON.stringify({ format, worksheet: basis.worksheet, content: basis.content, scope: basis.scope, links });
}
export function readMapping(raw: string, basis: Basis, allowed: number[]) {
  const doc = readLocalDocument(raw);
  if (!doc.root || doc.root.kind !== "object") throw Error("file");
  const m = JSON.parse(raw);
  const legacy = m.format === "studio.input-map.v1";
  const token = (v: unknown) => typeof v === "string" && /^[0-9a-f]{64}$/.test(v);
  if (
    Object.keys(m).length !== 5 ||
    (!legacy && m.format !== format) ||
    !token(m.worksheet) ||
    (legacy && m.worksheet !== basis.worksheet) ||
    !token(m.content) ||
    !token(m.scope) ||
    !Array.isArray(m.links) ||
    !m.links.length ||
    m.links.length > 12
  )
    throw Error("map");
  const exact = m.worksheet === basis.worksheet && m.content === basis.content && m.scope === basis.scope;
  const choices: Choices = {},
    seen = new Set<string>(),
    used = new Set<number>(),
    ambiguous = new Set<string>();
  for (const [i, v] of m.links.entries()) {
    const original = doc.root.children.get("links")?.children.get(String(i))?.children.get("line");
    if (
      !v ||
      typeof v !== "object" ||
      Object.keys(v).length !== (legacy ? 2 : 3) ||
      (!legacy && v.match !== null && !token(v.match)) ||
      !token(v.ref) ||
      seen.has(v.ref) ||
      used.has(v.line) ||
      !Number.isSafeInteger(v.line) ||
      v.line < 1 ||
      original?.token !== String(v.line)
    )
      throw Error("link");
    seen.add(v.ref);
    used.add(v.line);
  }
  // An exact replay stays on the same worksheet. A new batch can bring
  // across only a unique, unchanged input, never a side or a prior answer.
  const links = m.links as { line: number; ref: string; match?: string | null }[];
  const usedTargets = new Set<number>();
  for (const v of links) {
    const matches = basis.inputs.filter((item) =>
      exact || legacy ? item.ref === v.ref && (exact || item.known) : !!v.match && item.signature === v.match,
    );
    if (matches.length !== 1 || (!exact && !legacy && links.filter((old) => old.match === v.match).length !== 1)) {
      for (const item of matches) ambiguous.add(item.key);
      continue;
    }
    const item = matches[0];
    const line = exact || legacy ? v.line : item.eligible[0];
    if (
      !exact &&
      (item.eligible.length !== 1 || basis.inputs.some((other) => other !== item && other.signature === item.signature))
    ) {
      ambiguous.add(item.key);
      continue;
    }
    if (
      !allowed.includes(line) ||
      usedTargets.has(line) ||
      (item.question !== undefined && item.question !== line) ||
      (item.known && !item.eligible.includes(line))
    )
      continue;
    choices[item.key] = line;
    usedTargets.add(line);
  }
  return { choices, exact, ambiguous: [...ambiguous], missed: m.links.length - Object.keys(choices).length };
}
