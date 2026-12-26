import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { getLocalAgentDataPath } from "@/lib/agent/data-dir";
import { createToolApprovalScope } from "@/lib/agent/tool-approval-scope";
import { readDurableJsonStore, updateDurableJsonStore } from "@/features/persistence/durable-json-store";
import type { PublicShard } from "./public-catalog";
import { packCopyStamp, packDestination } from "./public-store";
import { assertOriginalWritable, migrationScope } from "./public-cache";
import { publicReportCount } from "./upgrade-history";
import { checkPin, downloadOrigins, PublicPackError } from "./public-store-http";

export type PackAction = "install" | "import" | "remove" | "migrate" | "rollback";
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const uuid = z.string().uuid();
const receipts = z
  .array(
    z
      .object({
        id: uuid,
        actor: digest,
        binding: digest,
        target: digest,
        state: z.enum(["completed", "failed", "unknown"]),
        time: z.number().int(),
      })
      .strict(),
  )
  .max(512);
type Journal = z.infer<typeof receipts>;
const journal = () => ({
  filePath: getLocalAgentDataPath("public-operation-receipts.json"),
  initial: (): Journal => [],
  validate: (v: unknown): v is Journal => receipts.safeParse(v).success,
});

// An uncommitted preview is deliberately lost on restart. Only the operator
// digest, operation ID, opaque binding and outcome survive a lost response.
const pending = new Map<string, { binding: string; actor: string; expires: number }>();
function actor(req: Request) {
  const owner = createToolApprovalScope(req);
  return hash([owner.actorDigest, req.headers.get("host") || new URL(req.url).host]);
}
function scope(req: Request, action: PackAction, shard: PublicShard) {
  checkPin(shard);
  const context = req.headers.get("x-studio-context");
  if (!digest.safeParse(context).success) throw new PublicPackError("review");
  const move =
    action === "migrate" || action === "rollback" ? migrationScope(shard, action === "rollback") : null;
  if (!move) assertOriginalWritable(shard);
  const { dest, identity, freeBytes } = move ?? packDestination();
  const migration = move
    ? {
        original: move.originalRoot,
        required: move.required,
        sameDevice: move.sameDevice,
        switched: !!move.row,
      }
    : undefined;
  const sources = action === "install" ? downloadOrigins : [];
  const references = action === "remove" ? publicReportCount(shard.id) : null;
  const copy = move ? null : packCopyStamp(shard);
  const target = hash([
    actor(req),
    context,
    action,
    shard.id,
    shard.repo,
    shard.file,
    shard.revision,
    shard.sha256,
    shard.bytes,
    shard.license,
    sources,
    dest,
  ]);
  const binding = hash([target, identity, copy, references]);
  return { binding, target, dest, freeBytes, sources, references, migration };
}

export function reviewPackOperation(req: Request, action: PackAction, shard: PublicShard) {
  if (!["install", "import", "remove", "migrate", "rollback"].includes(action))
    throw new PublicPackError("invalid_request");
  for (const [id, item] of pending) if (item.expires <= Date.now()) pending.delete(id);
  if (pending.size >= 512) throw new PublicPackError("busy");
  const { binding, dest, freeBytes, sources, references, migration } = scope(req, action, shard);
  if (migration && migration.switched !== (action === "rollback")) throw new PublicPackError("review");
  if (migration && migration.required > freeBytes) throw new PublicPackError("no_space");
  const id = randomUUID(),
    expires = Date.now() + 300_000;
  pending.set(id, { binding, actor: actor(req), expires });
  return {
    id,
    expires,
    action,
    shard: shard.id,
    sha256: shard.sha256,
    revision: shard.revision,
    dest,
    freeBytes,
    sources,
    references,
    migration,
  };
}
export type PackPreview = ReturnType<typeof reviewPackOperation>;

export function operationStatus(req: Request, id: string) {
  if (!uuid.safeParse(id).success) throw new PublicPackError("invalid_request");
  const owner = actor(req);
  const row = readDurableJsonStore(journal()).find((r) => r.id === id && r.actor === owner);
  return { id, state: row?.state ?? "unknown" };
}

export async function commitPackOperation(
  req: Request,
  action: PackAction,
  shard: PublicShard,
  apply: () => Promise<unknown>,
) {
  const id = req.headers.get("x-studio-operation");
  if (!id || !uuid.safeParse(id).success) throw new PublicPackError("review");
  const grant = pending.get(id);
  if (!grant) {
    const row = readDurableJsonStore(journal()).find((r) => r.id === id && r.actor === actor(req));
    if (row) {
      const current = scope(req, action, shard);
      if (row.target !== current.target || (row.state === "completed" && row.binding !== current.binding))
        throw new PublicPackError("review");
    }
    const state = row?.state;
    if (state === "completed") return { id, state, skipped: true };
    if (state === "failed") throw new PublicPackError("review");
    throw new PublicPackError("unknown");
  }
  pending.delete(id);
  const actual = scope(req, action, shard);
  if (grant.expires <= Date.now() || grant.actor !== actor(req) || actual.binding !== grant.binding)
    throw new PublicPackError("review");
  // Reserve synchronously before streaming even a single byte. On restart
  // 'unknown' is terminal for this ID. A lookup never executes an operation.
  updateDurableJsonStore(journal(), (rows) => {
    if (rows.some((r) => r.id === id)) throw new PublicPackError("unknown");
    return [
      ...rows.slice(-511),
      {
        id,
        actor: grant.actor,
        binding: grant.binding,
        target: actual.target,
        time: Date.now(),
        state: "unknown" as const,
      },
    ];
  });
  function settle(state: "completed" | "failed") {
    const binding = state === "completed" ? scope(req, action, shard).binding : actual.binding;
    updateDurableJsonStore(journal(), (rows) => {
      if (!rows.some((r) => r.id === id)) throw new PublicPackError("unknown");
      return rows.map((r) => (r.id === id ? { ...r, state, binding } : r));
    });
  }
  let result: unknown;
  try {
    result = await apply();
  } catch (error) {
    if (
      error instanceof PublicPackError &&
      !["unknown", "storage_unavailable", "damaged"].includes(error.code)
    )
      settle("failed");
    throw error;
  }
  try {
    settle("completed");
  } catch {
    throw new PublicPackError("unknown");
  }
  return { id, state: "completed", ...(result as object) };
}
