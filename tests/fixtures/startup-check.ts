import { createHash } from "node:crypto";
import { forMigration } from "./receipt-migration";
export function startupFixture(
  kind: "success" | "timeout" | "pressure" | "interrupted" | "failure" | "unsent" = "success",
  id = 1,
) {
  const r = forMigration();
  r.runId = "00000000-0000-4000-a000-" + String(id).padStart(12, "0");
  r.warmup.source = "observed";
  if (kind === "success") return r;
  r.stages = [];
  r.recipe.timeoutMs = kind === "timeout" ? 20000 : 60000;
  r.recipeSha256 = createHash("sha256").update(JSON.stringify(r.recipe)).digest("hex");
  if (kind === "pressure") {
    r.stopped = "memory-pressure";
    r.pressure!.peak = "critical";
    r.artifact = { status: "unknown" };
    return r;
  }
  r.stopped = kind === "interrupted" ? "budget" : kind === "unsent" ? "artifact-mismatch" : "warmup-failed";
  r.residency!.after = { status: "not-run", identity: "none", others: null };
  r.artifact = { status: "unknown" };
  const ms = kind === "unsent" ? null : kind === "timeout" ? 20002 : 100;
  r.warmup = {
    ...{ index: -1 },
    status: kind === "interrupted" ? "cancelled" : kind === "failure" ? "connection-error" : kind,
    elapsedMs: ms,
    loadMs: null,
    firstDeltaMs: null,
    firstVisibleMs: null,
    promptTokens: null,
    correct: false,
    timely: false,
    serverCancellation: ms == null ? null : "unknown",
  };
  return r;
}
