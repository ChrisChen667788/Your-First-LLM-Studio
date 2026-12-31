import { z } from "zod";
import { readObject } from "./portable-service-parser";
import { timingDigest } from "./portable-client-clock";
import { readReviewFile, reviewLimit } from "./recheck-review";

export type TurnFile = { raw: string; digest: string };
export type Materials = { request: TurnFile; parents: TurnFile[]; server?: TurnFile; answer?: TurnFile };
export const content = (f: TurnFile) => f.raw.replace(/^\uFEFF/, "");
export async function turnFile(raw: string): Promise<TurnFile> {
  return { raw, digest: await timingDigest(raw) };
}
export async function readTurnFiles(files: File[], current: () => boolean) {
  if (!files.length || files.length > 36 || files.reduce((n, f) => n + f.size, 0) > 36 * reviewLimit)
    throw Error();
  const out: TurnFile[] = [];
  for (const file of files) {
    const raw = await readReviewFile(file);
    if (!current()) return [];
    const entry = await turnFile(raw);
    if (!current()) return [];
    if (!out.some((v) => v.digest === entry.digest)) out.push(entry);
  }
  return out;
}
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const format = "studio.turn-files.v1";
const schema = z
  .object({
    format: z.literal(format),
    source: hash,
    request: hash,
    parents: z.array(hash).max(32),
    server: hash.nullable(),
    answer: hash.nullable(),
    rules: hash.nullable(),
    call: z.number().int().nonnegative().max(1023),
    branch: hash.nullable(),
    role: z.enum(["auto", "request"]),
  })
  .strict();
type Manifest = z.infer<typeof schema>;
export type FileRole = Manifest["role"];
export type Bookmark = { call: number; role: FileRole; branch?: string };
export type MissingRole = "parent" | "server" | "answer" | "rules" | "branch";
function validate(value: unknown) {
  if (!value || typeof value !== "object" || Object.keys(value).some((k) => !Object.hasOwn(schema.shape, k)))
    throw Error();
  const doc = schema.parse(value);
  const refs = [doc.request, ...doc.parents, doc.server, doc.answer].filter((s): s is string => !!s);
  if (new Set(refs).size !== refs.length || (doc.branch && !doc.parents.includes(doc.branch))) throw Error();
  return doc;
}
export async function makeManifest(source: string, files: Materials, mark: Bookmark, rules: string) {
  const doc = validate({
    format,
    source,
    request: files.request.digest,
    parents: files.parents.map((f) => f.digest),
    server: files.server?.digest ?? null,
    answer: files.answer?.digest ?? null,
    rules: rules ? await timingDigest(rules) : null,
    call: mark.call,
    role: mark.role,
    branch: mark.branch ?? null,
  });
  return JSON.stringify({ ...doc, check: await timingDigest(JSON.stringify(doc)) }, null, 2);
}
// Only reconnect user-selected bytes. A manifest cannot supply a filename, a
// session identifier, a permission flag, a prior verdict or a replacement value.
export async function reconnect(files: TurnFile[], source: string, rules: string) {
  const docs = files.flatMap((f) => {
    try {
      const obj = readObject(content(f));
      return obj.format === format ? [obj] : [];
    } catch {
      return [];
    }
  });
  if (docs.length !== 1) throw Error();
  const { check, ...fields } = docs[0];
  const doc = validate(fields);
  if (doc.source !== source || check !== (await timingDigest(JSON.stringify(doc)))) throw Error();
  const request = files.find((f) => f.digest === doc.request);
  if (!request) throw Error("request");
  const missing = new Set<MissingRole>();
  function locate(digest: string | null, role: MissingRole) {
    if (digest === null) return;
    const match = files.find((f) => f.digest === digest);
    if (!match) missing.add(role);
    return match;
  }
  const parents = doc.parents.map((id) => locate(id, "parent")).filter((v): v is TurnFile => !!v);
  const materials: Materials = {
    request,
    parents,
    server: locate(doc.server, "server"),
    answer: locate(doc.answer, "answer"),
  };
  if (doc.rules !== (rules ? await timingDigest(rules) : null)) missing.add("rules");
  const bookmark: Bookmark = { call: doc.call, role: doc.role, branch: locate(doc.branch, "branch")?.digest };
  return { materials, bookmark, missing: Array.from(missing) };
}

// A portable checklist contains only human review preferences. Always
// reselect the call and confirm sensitive fields against the new original.
const methods = z.enum(["unknown", "read", "write"]);
const checklist = z
  .object({
    format: z.literal("studio.turn-review.v1"),
    access: methods,
    verifyField: z.boolean(),
    checkRepeat: z.boolean(),
    requireInput: z.boolean(),
  })
  .strict();
export type Checklist = z.infer<typeof checklist>;
export const defaultChecklist: Checklist = {
  format: "studio.turn-review.v1",
  access: "unknown",
  verifyField: true,
  checkRepeat: true,
  requireInput: true,
};
export function readChecklist(raw: string) {
  const obj = readObject(raw);
  if (Object.keys(obj).some((k) => !Object.hasOwn(checklist.shape, k))) throw Error();
  return checklist.parse(obj);
}
export function shareCounts(
  rows: readonly {
    paired: boolean;
    conflict: boolean;
    changed: boolean;
    received: boolean;
    rendered: boolean;
    effective: boolean;
    repeat: boolean;
    answer: boolean;
  }[],
) {
  const counts = {
    records: rows.length,
    paired: 0,
    conflict: 0,
    changed: 0,
    received: 0,
    rendered: 0,
    effective: 0,
    repeat: 0,
    answer: 0,
  };
  for (const row of rows)
    for (const key of [
      "paired",
      "conflict",
      "changed",
      "received",
      "rendered",
      "effective",
      "repeat",
      "answer",
    ] as const)
      if (row[key] === true) counts[key]++;
  return JSON.stringify({ format: "studio.turn-counts.v1", counts }, null, 2);
}
