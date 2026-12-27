type Check = { id: string; status: "pass" | "blocked" | "watch" };
export type StarterDiagnostics = {
  gateway: string;
  storageConflict: boolean;
  host: { platform: string; architecture: string; nodeVersion: string; memoryBytes: number };
  checks: Check[];
  preview?: { version: string; buildId: string };
};

function record(v: unknown): v is Record<string, unknown> { return typeof v === "object" && v !== null && !Array.isArray(v); }
function token(v: unknown): v is string { return typeof v === "string" && /^[a-zA-Z0-9_.-]{1,48}$/.test(v); }

// Only retain fields rendered by the offline entry panel. A diagnostics endpoint
// may also include local directories and troubleshooting logs.
export function starterReadiness(value: unknown): StarterDiagnostics | null {
  if (!record(value) || !record(value.host) || !Array.isArray(value.checks)) return null;
  const { platform, architecture, memoryBytes, nodeVersion } = value.host;
  if (!token(platform) || !token(architecture) || !token(nodeVersion) ||
    typeof memoryBytes !== "number" || !Number.isSafeInteger(memoryBytes) || memoryBytes <= 0) return null;
  const checks: Check[] = [];
  for (const c of value.checks) {
    if (!record(c) || !token(c.id) || typeof c.status !== "string" || !["pass","blocked","watch"].includes(c.status) ||
       checks.some(row => row.id === c.id)) return null;
    checks.push({ id:c.id, status:c.status as Check["status"] });
  }
  const { gateway, preview } = value;
  return {
    host: { platform, architecture, memoryBytes, nodeVersion }, checks, storageConflict: value.storageConflict === true,
    gateway: typeof gateway === "string" && ["reachable","missing-runtime","offline"].includes(gateway) ? gateway : "unchecked",
    ...(record(preview) && token(preview.version) && token(preview.buildId) && { preview:{version:preview.version, buildId:preview.buildId} }),
  };
}

export function withinExampleDeadline(text: string, times: number[]) {
  const normalized = text.trim().normalize("NFKC");
  if (!/^\d{1,7}$/.test(normalized) || Number(normalized) <= 0) return null;
  return times.map(ms => ms <= Number(normalized));
}
