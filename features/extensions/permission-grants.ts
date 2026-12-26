import { randomUUID } from "crypto";
import os from "os";
import path from "path";
import { readExtensionTrustPolicy, validateExtensionManifest, type ExtensionManifest, type ExtensionPermission } from "@/features/extensions/registry";
import {
  readJsonFileDurably,
  updateJsonFileDurably,
} from "@/features/persistence/durable-json-file";

export const EXTENSION_PERMISSION_GRANTS_SCHEMA_VERSION = "extensions.permission-grants.v1" as const;
type Grant = { id: string; extensionId: string; permission: ExtensionPermission; resourceScope: string; packageDigest?: string; state: "active" | "revoked"; confirmed: boolean; grantedAt: string; expiresAt?: string; revokedAt?: string };
type Receipt = { id: string; generatedAt: string; status: "pass" | "failed"; checks: Record<string, boolean>; grantIds: string[] };
type Store = { schemaVersion: typeof EXTENSION_PERMISSION_GRANTS_SCHEMA_VERSION; grants: Grant[]; receipts: Receipt[] };
const DATA_DIR = process.env.LOCAL_AGENT_DATA_DIR || path.join(os.homedir(), "Library", "Application Support", "local-agent-lab", "observability");
const STORE_FILE = path.join(DATA_DIR, "extension-permission-grants.json");
const emptyStore = (): Store => ({ schemaVersion: EXTENSION_PERMISSION_GRANTS_SCHEMA_VERSION, grants: [], receipts: [] });
const isStore = (value: unknown): value is Store => {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<Store>;
  return candidate.schemaVersion === EXTENSION_PERMISSION_GRANTS_SCHEMA_VERSION
    && Array.isArray(candidate.grants)
    && Array.isArray(candidate.receipts);
};
const readStore = () => readJsonFileDurably(STORE_FILE, emptyStore, isStore);
const updateStore = (mutator: (store: Store) => Store) => updateJsonFileDurably(STORE_FILE, emptyStore, mutator, isStore);

const PERMISSIONS: ExtensionPermission[] = ["model:invoke", "retrieval:read", "workspace:read", "workspace:write", "command:execute", "network:access", "secret:read"];

export function grantExtensionPermission(input: { extensionId: string; permission: ExtensionPermission; resourceScope: string; packageDigest?: string; confirmed?: boolean; expiresAt?: string }) {
  const policy = readExtensionTrustPolicy();
  if (!input.extensionId.trim() || !PERMISSIONS.includes(input.permission)) throw new Error("Valid extension and permission are required.");
  const requiresConfirmation = policy.confirmationPermissions.includes(input.permission);
  if (requiresConfirmation && !input.confirmed) throw new Error(`${input.permission} requires explicit confirmation.`);
  if (!input.resourceScope.trim()) throw new Error("resourceScope is required.");
  if (input.packageDigest && !/^[a-f0-9]{64}$/u.test(input.packageDigest)) throw new Error("Package digest must be SHA-256.");
  const now = new Date().toISOString();
  if (input.expiresAt && (!Number.isFinite(Date.parse(input.expiresAt)) || Date.parse(input.expiresAt) <= Date.parse(now))) throw new Error("Grant expiry must be in the future.");
  const grant: Grant = { id: `extension-grant-${randomUUID()}`, extensionId: input.extensionId.trim(), permission: input.permission, resourceScope: input.resourceScope.trim(), ...(input.packageDigest ? { packageDigest: input.packageDigest } : {}), state: "active", confirmed: Boolean(input.confirmed), grantedAt: now, expiresAt: input.expiresAt };
  updateStore((store) => ({
    ...store,
    grants: [grant, ...store.grants.filter((entry) => !(entry.extensionId === grant.extensionId && entry.permission === grant.permission && entry.resourceScope === grant.resourceScope))],
  }));
  return grant;
}

export function revokeExtensionGrant(grantId: string) {
  const outcome: { value?: Grant } = {};
  updateStore((store) => {
    const current = store.grants.find((entry) => entry.id === grantId);
    if (!current) throw new Error("Extension permission grant was not found.");
    const next: Grant = { ...current, state: "revoked", revokedAt: new Date().toISOString() };
    outcome.value = next;
    return { ...store, grants: store.grants.map((entry) => entry.id === grantId ? next : entry) };
  });
  if (!outcome.value) throw new Error("Extension permission revoke did not complete.");
  return outcome.value;
}

export function authorizeExtensionPermission(input: { extensionId: string; permission: ExtensionPermission; resourceScope: string; packageDigest?: string; now?: Date }) {
  const now = input.now || new Date();
  return readStore().grants.some((entry) => entry.extensionId === input.extensionId && entry.permission === input.permission && entry.resourceScope === input.resourceScope && entry.state === "active" && entry.packageDigest === input.packageDigest && (!entry.expiresAt || Date.parse(entry.expiresAt) > now.getTime()));
}

export function grantWorkspaceSkillPermission(input: {
  manifest: ExtensionManifest; permission: ExtensionPermission; workspaceId: string;
  confirmed?: boolean; expiresAt: string;
}) {
  const validation = validateExtensionManifest(input.manifest, readExtensionTrustPolicy());
  if (!validation.valid || input.manifest.kind !== "skill" || !input.manifest.permissions.includes(input.permission)) {
    throw new Error("Skill manifest or declared permission is invalid.");
  }
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/u.test(input.workspaceId)) throw new Error("Invalid workspace scope.");
  if (!input.manifest.digest || !/^[a-f0-9]{64}$/u.test(input.manifest.digest)) throw new Error("Skill package requires a SHA-256 digest.");
  const expiresAt = Date.parse(input.expiresAt);
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now() || expiresAt > Date.now() + 24 * 60 * 60 * 1000) {
    throw new Error("Skill grants require an expiry within 24 hours.");
  }
  return grantExtensionPermission({ extensionId: input.manifest.id, permission: input.permission,
    resourceScope: `workspace:${input.workspaceId}`, packageDigest: input.manifest.digest,
    confirmed: input.confirmed, expiresAt: input.expiresAt });
}

export function authorizeWorkspaceSkillPermission(input: {
  extensionId: string; permission: ExtensionPermission; workspaceId: string; packageDigest: string; now?: Date;
}) {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/u.test(input.workspaceId) || !/^[a-f0-9]{64}$/u.test(input.packageDigest)) return false;
  return authorizeExtensionPermission({ extensionId: input.extensionId, permission: input.permission,
    resourceScope: `workspace:${input.workspaceId}`, packageDigest: input.packageDigest, now: input.now });
}

export function rehearseExtensionPermissionGrants() {
  let unconfirmedDenied = false;
  try { grantExtensionPermission({ extensionId: "local-rehearsal.acceptance-tool", permission: "workspace:write", resourceScope: "workspace:fixture", confirmed: false }); } catch { unconfirmedDenied = true; }
  const readGrant = grantExtensionPermission({ extensionId: "local-rehearsal.acceptance-tool", permission: "workspace:read", resourceScope: "workspace:fixture" });
  const writeGrant = grantExtensionPermission({ extensionId: "local-rehearsal.acceptance-tool", permission: "workspace:write", resourceScope: "workspace:fixture", confirmed: true });
  const allowedBeforeRevoke = authorizeExtensionPermission({ extensionId: writeGrant.extensionId, permission: writeGrant.permission, resourceScope: writeGrant.resourceScope });
  revokeExtensionGrant(writeGrant.id);
  const deniedAfterRevoke = !authorizeExtensionPermission({ extensionId: writeGrant.extensionId, permission: writeGrant.permission, resourceScope: writeGrant.resourceScope });
  const checks = { unconfirmedDangerousGrantDenied: unconfirmedDenied, readGrantAllowed: authorizeExtensionPermission({ extensionId: readGrant.extensionId, permission: readGrant.permission, resourceScope: readGrant.resourceScope }), confirmedWriteAllowed: allowedBeforeRevoke, revokedGrantDenied: deniedAfterRevoke };
  const receipt: Receipt = { id: `extension-grants-${randomUUID()}`, generatedAt: new Date().toISOString(), status: Object.values(checks).every(Boolean) ? "pass" : "failed", checks, grantIds: [readGrant.id, writeGrant.id] };
  updateStore((store) => ({ ...store, receipts: [receipt, ...store.receipts].slice(0, 100) }));
  return receipt;
}

export function readExtensionPermissionGrantEvidence() {
  const store = readStore();
  return { ...store, ok: true as const, generatedAt: new Date().toISOString(), latestPassing: store.receipts.find((entry) => entry.status === "pass") || null, totals: { grants: store.grants.length, active: store.grants.filter((entry) => entry.state === "active").length, revoked: store.grants.filter((entry) => entry.state === "revoked").length }, path: STORE_FILE };
}
