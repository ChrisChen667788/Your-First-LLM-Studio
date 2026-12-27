import {
  CATALOG_MAX_BYTES,
  parseCatalog,
  type Catalog,
  type CatalogChange,
  type CatalogResult,
  type CatalogStatus,
} from "./catalog-diff";

type Pair = { before?: Catalog; after?: Catalog; example?: boolean };
export type CatalogSession = { current: Pair; previous?: Pair };
export type Side = "before" | "after";

export function replaceCatalog(session: CatalogSession, side: Side, catalog: Catalog): CatalogSession {
  // Never compare user input to a synthetic example, even briefly.
  const base = session.current.example ? {} : session.current;
  return { current: { ...base, [side]: catalog }, previous: session.current };
}

export function undoCatalog(session: CatalogSession): CatalogSession {
  return session.previous ? { current: session.previous } : session;
}

export function catalogExample(): Pair {
  function item(name: string, fingerprint: string, quantization_level = "Q4_K_M") {
    return {
      name,
      digest: fingerprint.repeat(64),
      size: quantization_level === "Q8_0" ? 1500000000 : 900000000,
      details: { quantization_level },
    };
  }
  const common = [{ name: "demo:latest" }, item("demo:base", "e")];
  function example(models: unknown[]) {
    const result = parseCatalog(JSON.stringify({ models }));
    if (!result.ok) throw Error("invalid example");
    return result.catalog;
  }
  return {
    example: true,
    before: example([...common, item("demo:chat", "a"), item("demo:old", "b"), item("demo:small", "c")]),
    after: example([...common, item("demo:chat", "d", "Q8_0"), item("demo:renamed", "b"), item("demo:new", "f")]),
  };
}

export function readCatalog(file: File, signal: AbortSignal): Promise<CatalogResult> {
  if (file.size > CATALOG_MAX_BYTES) return Promise.resolve({ ok: false, problem: "large" });
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const reader = new FileReader();
    const cancel = () => reader.abort();
    signal.addEventListener("abort", cancel, { once: true });
    reader.onloadend = () => signal.removeEventListener("abort", cancel);
    reader.onabort = () => reject(signal.reason);
    reader.onerror = () => resolve({ ok: false, problem: "invalid" });
    reader.onload = () => {
      try {
        if (!(reader.result instanceof ArrayBuffer)) throw Error();
        resolve(parseCatalog(new TextDecoder("utf-8", { fatal: true }).decode(reader.result)));
      } catch {
        resolve({ ok: false, problem: "invalid" });
      }
    };
    reader.readAsArrayBuffer(file);
  });
}

export type CatalogFilter = CatalogStatus | "all" | "priority" | "configuration";
export const CATALOG_PAGE = 6;

// A triage order, not a confidence score. Configuration can change even
// when the two catalogs agree about the artifact.
function priority(row: CatalogChange) {
  if (row.status === "changed" || row.status === "ambiguous") return 0;
  if (row.changed.length > 0) return 1;
  if (row.status === "weak") return 2;
  if (row.status === "same") return 4;
  return 3;
}

export function orderCatalog(rows: CatalogChange[]) {
  return rows
    .map((change, i) => ({ change, id: i + 1, priority: priority(change) }))
    .sort((a, b) => a.priority - b.priority);
}

export function catalogPage(
  rows: ReturnType<typeof orderCatalog>,
  filter: CatalogFilter,
  query: string,
  page: number,
) {
  const needle = query.trim().normalize("NFC").toLowerCase();
  const filtered = rows.filter(({ change, priority }) => {
    if (
      filter === "priority"
        ? priority > 1
        : filter === "configuration"
          ? !change.changed.length
          : filter !== "all" && filter !== change.status
    )
      return false;
    return (
      !needle ||
      [change.before, change.after].some(
        (entry) => entry && entry.name.normalize("NFC").toLowerCase().includes(needle),
      )
    );
  });
  const count = filtered.length,
    pages = Math.max(1, Math.ceil(count / CATALOG_PAGE));
  const index = Math.max(0, Math.min(Number.isInteger(page) ? page : 0, pages - 1));
  return { count, pages, index, rows: filtered.slice(index * CATALOG_PAGE, (index + 1) * CATALOG_PAGE) };
}
