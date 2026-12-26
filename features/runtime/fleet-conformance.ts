import { randomUUID } from "crypto";
import os from "os";
import path from "path";
import { readServerInstanceRegistry } from "@/features/models/server-instance-registry";
import {
  prependDurableListEntry,
  readDurableList,
} from "@/features/persistence/durable-list-store";
import { conformanceEndpointDigest, readOpenAiCompatibleConformance, runOpenAiCompatibleConformance } from "@/features/runtime/openai-compatible-conformance";

export const RUNTIME_FLEET_CONFORMANCE_SCHEMA_VERSION = "runtime.fleet-conformance.v1" as const;
const DATA_DIR = process.env.LOCAL_AGENT_DATA_DIR || path.join(os.homedir(), "Library", "Application Support", "local-agent-lab", "observability");
const SNAPSHOT_FILE = path.join(DATA_DIR, "runtime-fleet-conformance.json");
const STALE_AFTER_MS = 7 * 24 * 60 * 60 * 1000;
type Snapshot = { id: string; generatedAt: string; status: "pass" | "hold"; servers: Array<{ serverId: string; backend: string; modelId?: string; status: "passing" | "failing" | "stale" | "missing"; reportId?: string; ageMs?: number }>; blockers: string[] };
function readSnapshots(): Snapshot[] {
  return readDurableList(
    SNAPSHOT_FILE,
    RUNTIME_FLEET_CONFORMANCE_SCHEMA_VERSION,
    "snapshots",
  );
}

function persist(snapshot: Snapshot) {
  prependDurableListEntry(
    SNAPSHOT_FILE,
    RUNTIME_FLEET_CONFORMANCE_SCHEMA_VERSION,
    "snapshots",
    snapshot,
    100,
  );
}

export function snapshotRuntimeFleetConformance() {
  const reports = readOpenAiCompatibleConformance().latestBaselines;
  const now = Date.now();
  const servers = readServerInstanceRegistry().instances.map((server) => {
    let endpointDigest: string | undefined;
    try { endpointDigest = conformanceEndpointDigest(server.baseUrl); } catch { /* Invalid server endpoints have no passing receipt. */ }
    const report = reports.find((entry) => entry.serverId === server.id && entry.model === server.activeModelId
      && endpointDigest !== undefined && entry.endpointDigest === endpointDigest);
    const ageMs = report ? now - Date.parse(report.generatedAt) : undefined;
    const status = !report ? "missing" as const : !report.ok ? "failing" as const
      : ageMs === undefined || !Number.isFinite(ageMs) || ageMs < 0 || ageMs > STALE_AFTER_MS
        ? "stale" as const : "passing" as const;
    return { serverId: server.id, backend: server.backend, modelId: server.activeModelId, status, reportId: report?.id, ageMs };
  });
  const blockers = servers.filter((server) => server.status !== "passing" && server.modelId).map((server) => `${server.serverId}/${server.modelId} is ${server.status}.`);
  const snapshot: Snapshot = { id: `fleet-${randomUUID()}`, generatedAt: new Date().toISOString(), status: blockers.length ? "hold" : "pass", servers, blockers };
  persist(snapshot); return snapshot;
}

export async function runFleetServerConformance(input: { serverId?: string; modelId?: string }) {
  const server = readServerInstanceRegistry().instances.find((entry) => entry.id === input.serverId);
  if (!server) throw new Error("Server instance was not found.");
  const model = input.modelId?.trim() || server.activeModelId || server.pinnedModelIds[0];
  if (!model) throw new Error("A model is required for fleet conformance.");
  const report = await runOpenAiCompatibleConformance({ serverId: server.id, baseUrl: server.baseUrl, model });
  return { report, snapshot: snapshotRuntimeFleetConformance() };
}

export function readRuntimeFleetConformanceEvidence() { const snapshots = readSnapshots(); const latest = snapshots[0] || null; const age = latest ? Date.now() - Date.parse(latest.generatedAt) : NaN; return { ok: true as const, schemaVersion: RUNTIME_FLEET_CONFORMANCE_SCHEMA_VERSION, generatedAt: new Date().toISOString(), snapshots, latestPassing: latest?.status === "pass" && Number.isFinite(age) && age >= 0 && age <= STALE_AFTER_MS ? latest : null, latest, path: SNAPSHOT_FILE }; }
