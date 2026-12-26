import { createHash } from "node:crypto";
import { z } from "zod";
import { getLocalAgentDataPath, getLocalAgentDataDir } from "@/lib/agent/data-dir";
import { readDurableJsonStore, updateDurableJsonStore } from "@/features/persistence/durable-json-store";
import { createToolApprovalScope } from "@/lib/agent/tool-approval-scope";
import type { PublicShard } from "./public-catalog";
import path from "node:path";

const phase = z.enum(["install", "import", "migrate", "rollback", "verify", "sample"]);
const entries = z
  .array(
    z
      .object({
        key: z.string().regex(/^[0-9a-f]{64}$/),
        phase,
        elapsed: z.number().int().nonnegative(),
        time: z.number().int(),
        files: z.number().int().min(1).max(2),
        count: z.number().int().optional(),
      })
      .strict(),
  )
  .max(256);
type Entries = z.infer<typeof entries>;
const journal = () => ({
  filePath: getLocalAgentDataPath("public-pack-steps.json"),
  initial: (): Entries => [],
  validate: (data: unknown): data is Entries => entries.safeParse(data).success,
});

function key(req: Request, shard: PublicShard) {
  const scope = createToolApprovalScope(req);
  return createHash("sha256")
    .update(
      JSON.stringify([
        scope.actorDigest,
        req.headers.get("host") || new URL(req.url).host,
        process.env.FIRST_LLM_PUBLIC_PACKS_DIR?.trim() || getLocalAgentDataDir(),
        shard.repo,
        shard.file,
        shard.revision,
        shard.sha256,
      ]),
    )
    .digest("hex");
}

// Time only completed phases. A failure to record auxiliary timing must never
// turn a successful transfer into a retry. No title, seed, answers or paths.
export async function measurePublicPhase<T>(
  req: Request,
  stage: z.infer<typeof phase>,
  files: PublicShard[],
  fn: () => Promise<T>,
  count?: number,
) {
  const start = performance.now();
  const result = await fn();
  const elapsed = Math.round(performance.now() - start);
  try {
    const completed = files.map((shard) => ({
      key: key(req, shard),
      phase: stage,
      elapsed,
      time: Date.now(),
      files: files.length,
      count,
    }));
    updateDurableJsonStore(journal(), (rows) =>
      [
        ...rows.filter((r) => r.phase !== stage || !completed.some((c) => c.key === r.key)),
        ...completed,
      ].slice(-256),
    );
  } catch {
    /* Show the most recent durable entry with its actual timestamp. */
  }
  return result;
}
export function packProgress(req: Request, shard: PublicShard) {
  const owner = key(req, shard);
  return {
    original: path.resolve(
      process.env.FIRST_LLM_PUBLIC_PACKS_DIR?.trim() || getLocalAgentDataDir(),
      "public-packs-v1",
    ),
    target: process.env.FIRST_LLM_PUBLIC_PACKS_TARGET?.trim() || null,
    history: getLocalAgentDataDir(),
    models: process.env.LOCAL_MODEL_DIR?.trim() || getLocalAgentDataPath("model-downloads"),
    steps: readDurableJsonStore(journal())
      .filter((r) => r.key === owner)
      .map((r) => ({
        phase: r.phase,
        elapsed: r.elapsed,
        time: r.time,
        files: r.files,
        count: r.count,
      })),
  };
}
