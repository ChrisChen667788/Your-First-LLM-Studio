import { countJsonMembers } from "@/lib/agent/benchmark-personal-json";

export const CATALOG_MAX_BYTES = 1024 * 1024;
export const CATALOG_MAX_ROWS = 1000;
export const catalogFields = [
  "digest",
  "quantization",
  "bytes",
  "loaded",
  "context",
  "maxContext",
  "variants",
  "selectedVariant",
] as const;
export const catalogStatuses = ["added", "removed", "ambiguous", "changed", "renamed", "weak", "same"] as const;
export type CatalogField = (typeof catalogFields)[number];
export type CatalogStatus = (typeof catalogStatuses)[number];
export type CatalogEntry = {
  name: string;
  digest: string | null;
  quantization: string | null;
  bytes: number | null;
  loaded: number | null;
  context: number | null;
  maxContext: number | null;
  variants: string[];
  selectedVariant: string | null;
};
export type Catalog = { kind: "ollama" | "lmstudio" | "openai"; rows: CatalogEntry[] };
type Issue = "invalid" | "large" | "mixed" | "duplicate" | "unsupported";
export type CatalogResult = { ok: true; catalog: Catalog } | { ok: false; problem: Issue };
export type CatalogChange = {
  before: CatalogEntry | null;
  after: CatalogEntry | null;
  status: CatalogStatus;
  changed: CatalogField[];
  unknown: CatalogField[];
};

type Row = Record<string, unknown>;
class Problem {
  constructor(readonly code: Issue) {}
}
function requireValue(valid: unknown, code: Issue): asserts valid {
  if (!valid) throw new Problem(code);
}
const isRow = (value: unknown): value is Row => value !== null && typeof value === "object" && !Array.isArray(value);
const malformed = /[\uD800-\uDFFF]/u;
function checkShape(value: unknown, depth = 0): number {
  requireValue(depth <= 32, "large");
  let members = 0;
  if (typeof value === "string") requireValue(!malformed.test(value), "invalid");
  else if (Array.isArray(value)) {
    for (const item of value) members += checkShape(item, depth + 1);
  } else if (isRow(value)) {
    for (const [key, child] of Object.entries(value)) {
      requireValue(!malformed.test(key), "invalid");
      members += 1 + checkShape(child, depth + 1);
    }
  }
  return members;
}

// Names and variant keys are private identifiers, retained only for local matching.
// Do not fold case, strip tags or infer properties from display names or paths.
function identifier(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 512 &&
    value === value.trim() &&
    !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value)
  );
}
function quantization(value: unknown) {
  if (typeof value !== "string" || value.length > 48) return null;
  // Keep only format labels. Free-form hints cannot act as evidence or UI text.
  return /^(?:(?:I?Q|TQ|UQ|BF|F|FP|MXFP|NVFP|U?INT)\d+[A-Z0-9_.-]*|(?:QAT[ _-]?)?\d+[ _-]?BITS?)$/i.test(value)
    ? value.toUpperCase()
    : null;
}
function positive(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : null;
}
function digest(value: unknown) {
  return typeof value === "string" && /^(?:sha256:)?[A-Fa-f0-9]{64}$/i.test(value)
    ? value.slice(-64).toLowerCase()
    : null;
}

function readEntry(row: Row, kind: Catalog["kind"]): CatalogEntry {
  const name = kind === "ollama" ? (row.name ?? row.model) : kind === "lmstudio" ? row.key : row.id;
  requireValue(identifier(name), "invalid");
  const entry: CatalogEntry = {
    name,
    digest: null,
    quantization: null,
    bytes: null,
    loaded: null,
    context: null,
    maxContext: null,
    variants: [],
    selectedVariant: null,
  };
  if (kind === "ollama") {
    requireValue(row.model == null || row.model === name, "mixed");
    entry.digest = digest(row.digest);
    entry.quantization = isRow(row.details) ? quantization(row.details.quantization_level) : null;
    entry.bytes = positive(row.size);
  } else if (kind === "openai") {
    requireValue(row.object == null || row.object === "model", "unsupported");
    entry.maxContext = positive(row.max_model_len);
  } else {
    entry.maxContext = positive(row.max_context_length);
    entry.bytes = positive(row.size_bytes);
    entry.quantization = quantization(isRow(row.quantization) ? row.quantization.name : row.quantization);
    const { loaded_instances: instances, variants, selected_variant: selected } = row;
    if (Array.isArray(instances)) {
      requireValue(instances.length <= CATALOG_MAX_ROWS, "large");
      if (instances.every(isRow)) {
        entry.loaded = instances.length;
        // A catalog entry alone cannot select one of several runtime instances.
        if (instances.length === 1 && isRow(instances[0].config))
          entry.context = positive(instances[0].config.context_length);
      }
    }
    if (Array.isArray(variants)) {
      requireValue(variants.length <= CATALOG_MAX_ROWS, "large");
      if (variants.every(identifier)) {
        entry.variants = [...new Set(variants)].sort();
        if (identifier(selected) && entry.variants.includes(selected)) entry.selectedVariant = selected;
      }
    }
  }
  return entry;
}

function rowKind(row: Row): Catalog["kind"] {
  const native = "key" in row;
  const tags = "name" in row || "model" in row;
  const compatible = "id" in row;
  const count = Number(native) + Number(tags) + Number(compatible);
  requireValue(count <= 1, "mixed");
  requireValue(count === 1, "unsupported");
  return native ? "lmstudio" : tags ? "ollama" : "openai";
}

export function parseCatalog(raw: string): CatalogResult {
  try {
    requireValue(typeof raw === "string", "invalid");
    requireValue(
      raw.length <= CATALOG_MAX_BYTES && new TextEncoder().encode(raw).byteLength <= CATALOG_MAX_BYTES,
      "large",
    );
    // JSON.parse may round a decimal to an integer. Parse the original syntax
    // first, then discard non-integer numeric spellings without touching strings.
    let value: unknown = JSON.parse(raw);
    if (/\d[.eE]/.test(raw)) {
      const exact = raw.replace(/"(?:\\.|[^"\\])*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/gu, (token) =>
        token.startsWith('"') || !/[.eE]/.test(token) ? token : "null",
      );
      if (exact !== raw) value = JSON.parse(exact);
    }
    requireValue(isRow(value), "unsupported");
    requireValue(checkShape(value) === countJsonMembers(raw, true), "duplicate");
    requireValue(value.error == null, "invalid");
    const compatible = "data" in value;
    requireValue(!compatible || !("models" in value), "mixed");
    requireValue(compatible || "models" in value, "unsupported");
    if (compatible) requireValue(value.object == null || value.object === "list", "unsupported");
    const rows = compatible ? value.data : value.models;
    requireValue(Array.isArray(rows), "invalid");
    requireValue(rows.length <= CATALOG_MAX_ROWS, "large");
    // An empty native list is ambiguous between LM Studio and Ollama.
    requireValue(compatible || rows.length > 0, "unsupported");
    const catalog: Catalog = { kind: "openai", rows: [] };
    for (const row of rows) {
      requireValue(isRow(row), "invalid");
      const kind = rowKind(row);
      requireValue(compatible === (kind === "openai"), "mixed");
      if (catalog.rows.length === 0) catalog.kind = kind;
      requireValue(kind === catalog.kind, "mixed");
      catalog.rows.push(readEntry(row, kind));
    }
    return { ok: true, catalog };
  } catch (error) {
    return { ok: false, problem: error instanceof Problem ? error.code : "invalid" };
  }
}

function comparison(before: CatalogEntry | null, after: CatalogEntry | null, status: CatalogStatus): CatalogChange {
  const changed: CatalogField[] = [],
    unknown: CatalogField[] = [];
  if (before && after)
    for (const field of catalogFields) {
      const left = before[field],
        right = after[field];
      if (
        left === null ||
        right === null ||
        (Array.isArray(left) && !left.length) ||
        (Array.isArray(right) && !right.length)
      ) {
        unknown.push(field);
      } else if (Array.isArray(left) && Array.isArray(right)) {
        if (left.length !== right.length || left.some((v, i) => v !== right[i])) changed.push(field);
      } else if (left !== right) changed.push(field);
    }
  return { before, after, status, changed, unknown };
}

function index(rows: CatalogEntry[], field: "name" | "digest") {
  const result = new Map<string, CatalogEntry[]>();
  for (const row of rows) {
    const key = row[field];
    if (key === null) continue;
    const set = result.get(key);
    if (set) set.push(row);
    else result.set(key, [row]);
  }
  return result;
}

export function diffCatalog(before: Catalog, after: Catalog): CatalogChange[] {
  const changes: CatalogChange[] = [];
  // Catalogs from different protocols can expose unrelated aliases.
  if (before.kind !== after.kind) {
    return [
      ...before.rows.map((row) => comparison(row, null, "ambiguous")),
      ...after.rows.map((row) => comparison(null, row, "ambiguous")),
    ];
  }
  const oldNames = index(before.rows, "name"),
    newNames = index(after.rows, "name");
  const oldHashes = index(before.rows, "digest"),
    newHashes = index(after.rows, "digest");
  const matched = new Set<CatalogEntry>();
  const conflict = (name: string) => (oldNames.get(name)?.length ?? 0) > 1 || (newNames.get(name)?.length ?? 0) > 1;
  for (const left of before.rows) {
    const right = newNames.get(left.name)?.[0];
    if (conflict(left.name)) {
      // Show every unpaired row. Zipping duplicates by position fabricates a change.
      changes.push(comparison(left, null, "ambiguous"));
    } else if (right) {
      matched.add(right);
      const status = !left.digest || !right.digest ? "weak" : left.digest === right.digest ? "same" : "changed";
      changes.push(comparison(left, right, status));
    } else {
      // Exact names always take precedence. Renaming requires a unique digest in
      // *both* full catalogs, not merely among the rows that remain unmatched.
      const hits = left.digest ? newHashes.get(left.digest) : undefined;
      if (!left.digest || !hits) changes.push(comparison(left, null, "removed"));
      else if (
        hits.length === 1 &&
        oldHashes.get(left.digest)?.length === 1 &&
        !oldNames.has(hits[0].name) &&
        !conflict(hits[0].name)
      ) {
        matched.add(hits[0]);
        changes.push(comparison(left, hits[0], "renamed"));
      } else changes.push(comparison(left, null, "ambiguous"));
    }
  }
  for (const right of after.rows)
    if (!matched.has(right)) {
      const uncertain = conflict(right.name) || (right.digest !== null && oldHashes.has(right.digest));
      changes.push(comparison(null, right, uncertain ? "ambiguous" : "added"));
    }
  return changes;
}

// Explicit allowlist. Never serialize the rows themselves or use user values as keys.
export function shareCatalogDiff(rows: CatalogChange[]) {
  return {
    schema: "first-llm-studio.catalog-diff.v1" as const,
    total: rows.length,
    statuses: Object.fromEntries(
      catalogStatuses.map((key) => [key, rows.filter((row) => row.status === key).length]),
    ) as Record<CatalogStatus, number>,
    changed: Object.fromEntries(
      catalogFields.map((key) => [key, rows.filter((row) => row.changed.includes(key)).length]),
    ) as Record<CatalogField, number>,
    unknown: Object.fromEntries(
      catalogFields.map((key) => [key, rows.filter((row) => row.unknown.includes(key)).length]),
    ) as Record<CatalogField, number>,
  };
}
