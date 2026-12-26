/** Local audit only. No downloads, prompts, predictions or user history. */
import { parseArgs } from "node:util";
import { publicShards } from "@/features/benchmark/public-catalog";
import { publicPackStatus, withPublicFiles } from "@/features/benchmark/public-store";
import { alignPublicItems, indexShard } from "@/features/benchmark/public-adapter";

async function main() {
  const { values } = parseArgs({ options: { family: { type: "string" }, all: { type: "boolean" } } });
  if (values.family !== undefined && !["belebele", "mmmlu"].includes(values.family))
    throw new Error("Use --family belebele or --family mmmlu.");
  const selected = publicShards.filter((s) => !values.family || s.family === values.family);
  const { installed, damaged } = await publicPackStatus(selected);
  const results = [];
  for (const family of [...new Set(selected.map((s) => s.family))]) {
    const files = selected.filter((s) => s.family === family && installed.includes(s.id));
    if (!files.length) continue;
    const indices: Awaited<ReturnType<typeof indexShard>>[] = [];
    for (const shard of files) indices.push(await withPublicFiles([shard], ([file]) => indexShard(file)));
    const { pool, conflicts, incomplete, missing } = alignPublicItems(indices);
    results.push({
      family,
      files: files.map((s, i) => ({
        id: s.id,
        sha256: s.sha256,
        total: s.rows,
        unusable: indices[i].rejected.size,
      })),
      commonKeys: pool.length,
      materialGroups: new Set(pool.map((x) => x.group)).size,
      conflicts,
      incomplete,
      missing,
    });
  }
  const absent = selected.filter((s) => !installed.includes(s.id) && !damaged.includes(s.id)).map((s) => s.id);
  console.log(JSON.stringify({ scope: "installed files only", results, absent, damaged }, null, 2));
  if (!results.length || damaged.length || (values.all && absent.length)) process.exitCode = 1;
}
main().catch(() => {
  console.error("Check the local data directory, file revisions, and --family selection.");
  process.exitCode = 1;
});
