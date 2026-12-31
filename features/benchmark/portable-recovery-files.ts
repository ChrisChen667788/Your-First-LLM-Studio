import { readLocalDocument } from "./personal-json-document";
import { pairMaterial, readMaterial, limits, type MaterialFile, type Material } from "./portable-intake";
import type { Scope } from "./portable-scope";
import type { PortablePlan, PortableSide } from "./portable-types";

const format = "studio.recovery-files.v1";
export const manifestLimit = 8192;
export const contextFields = ["system", "backend", "artifact", "operator"] as const;
export type RecoveryContext = Partial<Record<(typeof contextFields)[number], string>>;
export type RecoveryInput = { plan: PortablePlan; active: Scope; side: PortableSide; mode: Material };
const purposes = ["input", "answer", "mixed", "inspect"] as const;
type Purpose = (typeof purposes)[number];
type Manifest = {
  format: typeof format;
  scope: string;
  mode: Material;
  side: PortableSide;
  fingerprints: RecoveryContext;
  parts: { purpose: Purpose; hash: string }[];
};
export type RecoveryState = { manifest: Manifest; files: (MaterialFile | null)[]; skipped: number };

const hashPattern = /^[0-9a-f]{64}$/;
const digest = async (text: string) => {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), (x) => x.toString(16).padStart(2, "0")).join("");
};
async function fingerprint(scope: string, context: RecoveryContext) {
  const data: RecoveryContext = {};
  for (const field of contextFields) {
    const value = context[field]?.trim();
    if (!value) continue;
    if (value.length > 128) throw Error("context");
    data[field] = await digest(JSON.stringify([scope, field, value]));
  }
  return data;
}
export async function compareRecoveryContext(manifest: Manifest, context: RecoveryContext) {
  const target = await fingerprint(manifest.scope, context);
  return contextFields.map((field) => {
    const previous = manifest.fingerprints[field];
    return {
      field,
      state:
        !previous || !target[field]
          ? ("unknown" as const)
          : previous === target[field]
            ? ("same" as const)
            : ("different" as const),
    };
  });
}

// Labels are hints for locating files. Actual matches are based on their content;
// all restored inputs still go through the standard pairing checks.
function purpose(file: MaterialFile, mode: Material): Purpose {
  if (mode === "plain" || mode === "raw") return "answer";
  const labels = new Set<Purpose>();
  for (const line of file.lines) {
    if (!line.trim()) continue;
    const root = readLocalDocument(line).root;
    if (root?.kind !== "object") return "inspect";
    const has = (keys: string[]) => keys.some((k) => root.children.has(k));
    if (has(["reply", "response", "output", "message", "choices", "done", "error"])) labels.add("answer");
    else if (has(["prompt", "body", "input", "messages"])) labels.add("input");
    else return "inspect";
  }
  return labels.size > 1 ? "mixed" : (labels.values().next().value ?? "inspect");
}
const fileDigest = (scope: string, file: MaterialFile) => digest(JSON.stringify([scope, file.bytes, file.text]));

export async function recoveryManifest(input: RecoveryInput, files: MaterialFile[], context: RecoveryContext) {
  const { active, mode, side } = input;
  if (!files.length || files.length > limits.files || files.some((f) => !f.text.trim() || f.bytes > limits.bytes))
    throw Error("files");
  const parts = await Promise.all(
    files.map(async (file) => ({
      purpose: purpose(file, mode),
      hash: await fileDigest(active.scope, file),
    })),
  );
  const manifest: Manifest = {
    format,
    scope: active.scope,
    side,
    mode,
    fingerprints: await fingerprint(active.scope, context),
    parts,
  };
  const raw = JSON.stringify(manifest, null, 2);
  readRecoveryManifest(input, raw);
  return raw;
}

export function readRecoveryManifest(input: RecoveryInput, raw: string): RecoveryState {
  if (raw.length > manifestLimit || readLocalDocument(raw).root?.kind !== "object") throw Error("manifest");
  const m: Manifest = JSON.parse(raw);
  const isHash = (v: unknown) => typeof v === "string" && hashPattern.test(v);
  if (
    Object.keys(m).length !== 6 ||
    m.format !== format ||
    !isHash(m.scope) ||
    m.scope !== input.active.scope ||
    m.mode !== input.mode ||
    m.side !== input.side ||
    !input.active[m.side].length ||
    !m.fingerprints ||
    typeof m.fingerprints !== "object" ||
    Array.isArray(m.fingerprints) ||
    Object.keys(m.fingerprints).some(
      (k) => !contextFields.some((field) => field === k && isHash(m.fingerprints[field])),
    ) ||
    !Array.isArray(m.parts) ||
    !m.parts.length ||
    m.parts.length > limits.files ||
    ((m.mode === "plain" || m.mode === "raw") && m.parts.length !== 1) ||
    m.parts.some((p) => !p || Object.keys(p).length !== 2 || !purposes.includes(p.purpose) || !isHash(p.hash))
  )
    throw Error("manifest");
  return { manifest: m, files: m.parts.map(() => null), skipped: 0 };
}

// Consume each candidate once, in the original file order. One selected copy
// cannot satisfy multiple requirements. Previously restored bytes stay intact.
export async function matchRecoveryFiles(state: RecoveryState, candidates: readonly Blob[], current = () => true) {
  const data = await readMaterial(candidates, current);
  if (!data || !current()) return;
  const hashes = await Promise.all(data.map((f) => fileDigest(state.manifest.scope, f)));
  if (!current()) return;
  const used = new Set<number>();
  const files = state.files.map((prior, slot) => {
    if (prior) return prior;
    const part = state.manifest.parts[slot];
    const i = hashes.findIndex(
      (hash, i) => !used.has(i) && hash === part.hash && purpose(data[i], state.manifest.mode) === part.purpose,
    );
    if (i === -1) return null;
    used.add(i);
    return { ...data[i], index: slot + 1 };
  });
  return { manifest: state.manifest, files, skipped: hashes.length - used.size };
}

export async function recoveryInspection(input: RecoveryInput, state: RecoveryState, current = () => true) {
  const { scope, mode, side } = state.manifest;
  if (scope !== input.active.scope || side !== input.side || mode !== input.mode) throw Error("scope");
  const ready = state.files.filter((file): file is MaterialFile => !!file);
  if (!ready.length) throw Error("files");
  const rows = await pairMaterial(input.plan, input.active, side, ready, mode, current);
  if (!rows || !current()) return;
  const paired = rows.filter(
    (row) => !row.problem && row.question && input.active[side].includes(row.question) && row.reply,
  ).length;
  return { paired, inspect: rows.length - paired, missing: state.files.length - ready.length };
}
