import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import { readDurableJsonStore, updateDurableJsonStore } from "@/features/persistence/durable-json-store";

export const WORKFLOW_PACKAGE_LINEAGE_SCHEMA_VERSION = "workflows.package-lineage.v1" as const;
const sha256Schema = z.string().regex(/^[a-f0-9]{64}$/u);
const packageRefSchema = z.object({
  packageId: z.string().trim().min(1).max(160),
  version: z.number().int().positive(),
  digest: sha256Schema,
}).strict();
const grantScopeSchema = z.enum(["invoke", "resource:create", "resource:cleanup-owned"]);
const packageManifestSchema = z.object({
  ref: packageRefSchema,
  dependencies: z.array(packageRefSchema).max(128).default([]),
  resources: z.array(z.object({
    resourceId: z.string().trim().min(1).max(240),
    sourceDestinationId: z.string().trim().min(1).max(160),
  }).strict()).max(2048).default([]),
}).strict();
const lineageInputSchema = z.object({
  root: packageRefSchema,
  packages: z.array(packageManifestSchema).min(1).max(256),
  destinationBindings: z.array(z.object({
    sourceDestinationId: z.string().trim().min(1).max(160),
    destinationId: z.string().trim().min(1).max(160),
  }).strict()).max(256),
}).strict();

type PackageRef = z.infer<typeof packageRefSchema>;
type GrantScope = "invoke" | "resource:create" | "resource:cleanup-owned";
export type WorkflowInvocationGrantScope = GrantScope;
export type WorkflowPackageLineageInput = z.input<typeof lineageInputSchema>;
type CreatedResource = { resourceId: string; recordedAt: string };
type InvocationGrant = {
  id: string;
  invocationId: string;
  closureDigest: string;
  destinationDigest: string;
  actorDigest: string;
  workspaceDigest: string;
  scopes: GrantScope[];
  tokenDigest: string;
  state: "active" | "revoked";
  createdAt: string;
  expiresAt: string;
  revokedAt?: string;
  createdResources: CreatedResource[];
};
type LineageStore = {
  schemaVersion: typeof WORKFLOW_PACKAGE_LINEAGE_SCHEMA_VERSION;
  grants: InvocationGrant[];
};

const storedGrantSchema = z.object({
  id: z.string().min(1).max(200),
  invocationId: z.string().min(1).max(160),
  closureDigest: sha256Schema,
  destinationDigest: sha256Schema,
  actorDigest: sha256Schema,
  workspaceDigest: sha256Schema,
  scopes: z.array(grantScopeSchema).min(1).max(3),
  tokenDigest: sha256Schema,
  state: z.enum(["active", "revoked"]),
  createdAt: z.string().datetime(),
  expiresAt: z.string().datetime(),
  revokedAt: z.string().datetime().optional(),
  createdResources: z.array(z.object({
    resourceId: z.string().min(1).max(240),
    recordedAt: z.string().datetime(),
  }).strict()).max(1000),
}).strict();
const lineageStoreSchema = z.object({
  schemaVersion: z.literal(WORKFLOW_PACKAGE_LINEAGE_SCHEMA_VERSION),
  grants: z.array(storedGrantSchema).max(500),
}).strict();

const DATA_DIR = process.env.LOCAL_AGENT_DATA_DIR || path.join(os.homedir(), "Library", "Application Support", "local-agent-lab", "observability");
const STORE_FILE = path.join(DATA_DIR, "workflow-package-lineage.json");

function isLineageStore(value: unknown): value is LineageStore {
  return lineageStoreSchema.safeParse(value).success;
}

const storeOptions = {
  filePath: STORE_FILE,
  initial: (): LineageStore => ({ schemaVersion: WORKFLOW_PACKAGE_LINEAGE_SCHEMA_VERSION, grants: [] }),
  validate: isLineageStore,
};

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, child]) => [key, canonical(child)]));
  }
  return value;
}

function digest(value: unknown) {
  return createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex");
}

function identityDigest(value: string, label: string) {
  const normalized = value.trim();
  if (!normalized || normalized.length > 512 || /[\u0000-\u001f\u007f]/u.test(normalized)) {
    throw new Error(`${label} must be a non-empty bounded identity.`);
  }
  return createHash("sha256").update(normalized).digest("hex");
}

function refKey(ref: PackageRef) {
  return `${ref.packageId}@${ref.version}`;
}

export function compileWorkflowPackageLineage(value: unknown) {
  const input = lineageInputSchema.parse(value);
  const packages = new Map<string, z.infer<typeof packageManifestSchema>>();
  for (const entry of input.packages) {
    const key = refKey(entry.ref);
    const previous = packages.get(key);
    if (previous) throw new Error(`Package manifest contains duplicate immutable ref ${key}.`);
    const dependencyKeys = entry.dependencies.map(refKey);
    if (new Set(dependencyKeys).size !== dependencyKeys.length) throw new Error(`Package ${key} repeats a dependency ref.`);
    const resourceIds = entry.resources.map((resource) => resource.resourceId);
    if (new Set(resourceIds).size !== resourceIds.length) throw new Error(`Package ${key} repeats a resource id.`);
    packages.set(key, entry);
  }

  const destinationBySource = new Map<string, string>();
  const destinationOwners = new Map<string, string>();
  for (const binding of input.destinationBindings) {
    if (destinationBySource.has(binding.sourceDestinationId)) {
      throw new Error(`Destination source ${binding.sourceDestinationId} is mapped more than once.`);
    }
    const owner = destinationOwners.get(binding.destinationId);
    if (owner && owner !== binding.sourceDestinationId) {
      throw new Error(`Destination ${binding.destinationId} is assigned to multiple source identities.`);
    }
    destinationBySource.set(binding.sourceDestinationId, binding.destinationId);
    destinationOwners.set(binding.destinationId, binding.sourceDestinationId);
  }

  const states = new Map<string, "visiting" | "visited">();
  const ordered: Array<z.infer<typeof packageManifestSchema>> = [];
  const visit = (ref: PackageRef) => {
    const key = refKey(ref);
    const entry = packages.get(key);
    if (!entry) throw new Error(`Pinned dependency ${key} is missing from the supplied package closure.`);
    if (entry.ref.digest !== ref.digest) throw new Error(`Pinned digest mismatch for package ${key}.`);
    const state = states.get(key);
    if (state === "visiting") throw new Error(`Workflow package dependency cycle detected at ${key}.`);
    if (state === "visited") return;
    states.set(key, "visiting");
    for (const dependency of [...entry.dependencies].sort((left, right) => refKey(left).localeCompare(refKey(right)))) visit(dependency);
    states.set(key, "visited");
    ordered.push(entry);
  };
  visit(input.root);
  if (ordered.length !== packages.size) throw new Error("Package closure contains unrelated manifests outside the requested root.");

  const remappedResources = ordered.flatMap((entry) => entry.resources.map((resource) => {
    const destinationId = destinationBySource.get(resource.sourceDestinationId);
    if (!destinationId) throw new Error(`No destination binding was supplied for ${resource.sourceDestinationId}.`);
    return {
      packageId: entry.ref.packageId,
      packageVersion: entry.ref.version,
      packageDigest: entry.ref.digest,
      resourceId: resource.resourceId,
      sourceDestinationId: resource.sourceDestinationId,
      destinationId,
    };
  })).sort((left, right) => left.packageId.localeCompare(right.packageId) || left.resourceId.localeCompare(right.resourceId));
  const dependencyClosure = ordered.map((entry) => entry.ref);
  const destinationBindings = [...input.destinationBindings].sort((left, right) => left.sourceDestinationId.localeCompare(right.sourceDestinationId));
  const closureDigest = digest(dependencyClosure);
  const destinationDigest = digest(destinationBindings);
  return {
    ok: true as const,
    schemaVersion: WORKFLOW_PACKAGE_LINEAGE_SCHEMA_VERSION,
    root: input.root,
    dependencyClosure,
    remappedResources,
    destinationBindings,
    closureDigest,
    destinationDigest,
    planDigest: digest({ closureDigest, destinationDigest, remappedResources }),
    executable: false as const,
    scope: "lineage-review-only" as const,
  };
}

function tokenHash(token: string) {
  return createHash("sha256").update(token).digest();
}

function tokenMatches(token: string, expectedHex: string) {
  const left = tokenHash(token);
  const right = Buffer.from(expectedHex, "hex");
  return right.length === left.length && timingSafeEqual(left, right);
}

export function issueWorkflowInvocationGrant(input: {
  invocationId: string;
  actorId: string;
  workspaceId: string;
  lineage: unknown;
  scopes: GrantScope[];
  ttlMinutes?: number;
}) {
  const lineage = compileWorkflowPackageLineage(input.lineage);
  const invocationId = input.invocationId.trim();
  if (!invocationId || invocationId.length > 160 || /[\u0000-\u001f\u007f]/u.test(invocationId)) throw new Error("invocationId is required and must be bounded.");
  const scopes = [...new Set(z.array(grantScopeSchema).min(1).max(3).parse(input.scopes))];
  if (!scopes.includes("invoke") || scopes.some((scope) => !["invoke", "resource:create", "resource:cleanup-owned"].includes(scope))) {
    throw new Error("Invocation grants require the invoke scope and only declared resource scopes.");
  }
  const ttlMinutes = Math.max(1, Math.min(30, Math.floor(input.ttlMinutes || 10)));
  const token = `wfi_${randomBytes(32).toString("base64url")}`;
  const createdAt = new Date();
  const grant: InvocationGrant = {
    id: `workflow-invocation-grant-${randomUUID()}`,
    invocationId,
    closureDigest: lineage.closureDigest,
    destinationDigest: lineage.destinationDigest,
    actorDigest: identityDigest(input.actorId, "actorId"),
    workspaceDigest: identityDigest(input.workspaceId, "workspaceId"),
    scopes,
    tokenDigest: tokenHash(token).toString("hex"),
    state: "active",
    createdAt: createdAt.toISOString(),
    expiresAt: new Date(createdAt.getTime() + ttlMinutes * 60_000).toISOString(),
    createdResources: [],
  };
  updateDurableJsonStore(storeOptions, (store) => ({ ...store, grants: [grant, ...store.grants].slice(0, 500) }));
  const { tokenDigest: _tokenDigest, ...publicGrant } = grant;
  return { grant: publicGrant, token, security: { plaintextPersisted: false as const }, lineage };
}

export function authorizeWorkflowInvocation(input: {
  token: string;
  invocationId: string;
  actorId: string;
  workspaceId: string;
  closureDigest: string;
  destinationDigest: string;
  scope: GrantScope;
  now?: Date;
}) {
  if (input.token.length < 20 || input.token.length > 128) return false;
  const actorDigest = identityDigest(input.actorId, "actorId");
  const workspaceDigest = identityDigest(input.workspaceId, "workspaceId");
  return readDurableJsonStore(storeOptions).grants.some((grant) =>
    tokenMatches(input.token, grant.tokenDigest) &&
    grant.state === "active" &&
    grant.invocationId === input.invocationId &&
    grant.actorDigest === actorDigest &&
    grant.workspaceDigest === workspaceDigest &&
    grant.closureDigest === input.closureDigest &&
    grant.destinationDigest === input.destinationDigest &&
    grant.scopes.includes(input.scope) &&
    Date.parse(grant.expiresAt) > (input.now || new Date()).getTime(),
  );
}

export function recordWorkflowInvocationResources(input: {
  grantId: string;
  invocationId: string;
  resourceIds: string[];
  now?: Date;
}) {
  const resourceIds = [...new Set(input.resourceIds.map((value) => value.trim()).filter(Boolean))];
  if (!resourceIds.length || resourceIds.length > 1000 || resourceIds.some((value) => value.length > 240)) {
    throw new Error("Created resource IDs must contain 1 to 1000 bounded unique values.");
  }
  const now = input.now || new Date();
  const store = updateDurableJsonStore(storeOptions, (current) => {
    const grant = current.grants.find((entry) => entry.id === input.grantId);
    if (!grant || grant.invocationId !== input.invocationId || grant.state !== "active" ||
        Date.parse(grant.expiresAt) <= now.getTime() || !grant.scopes.includes("resource:create")) {
      throw new Error("The invocation grant is not active for resource creation.");
    }
    const existing = new Set(grant.createdResources.map((resource) => resource.resourceId));
    if (resourceIds.some((resourceId) => existing.has(resourceId))) throw new Error("Resource ownership was already recorded for this invocation.");
    const alreadyOwned = new Set(current.grants
      .filter((entry) => entry.id !== grant.id)
      .flatMap((entry) => entry.createdResources.map((resource) => resource.resourceId)));
    if (resourceIds.some((resourceId) => alreadyOwned.has(resourceId))) throw new Error("A resource cannot be claimed by multiple invocation grants.");
    const createdResources = [...grant.createdResources, ...resourceIds.map((resourceId) => ({ resourceId, recordedAt: now.toISOString() }))];
    return {
      ...current,
      grants: current.grants.map((entry) => entry.id === grant.id ? { ...entry, createdResources } : entry),
    };
  });
  const grant = store.grants.find((entry) => entry.id === input.grantId)!;
  return { ok: true as const, grantId: grant.id, invocationId: grant.invocationId, createdResources: grant.createdResources };
}

export function buildWorkflowInvocationCleanupPlan(input: {
  grantId: string;
  invocationId: string;
  resourceIds: string[];
}) {
  const grant = readDurableJsonStore(storeOptions).grants.find((entry) => entry.id === input.grantId);
  if (!grant || grant.invocationId !== input.invocationId || !grant.scopes.includes("resource:cleanup-owned")) {
    throw new Error("Invocation grant does not own cleanup authority for this invocation.");
  }
  const requested = [...new Set(input.resourceIds.map((value) => value.trim()).filter(Boolean))];
  if (requested.length > 1000 || requested.some((resourceId) => resourceId.length > 240)) {
    throw new Error("Cleanup resource IDs must be at most 1000 bounded values.");
  }
  const owned = new Set(grant.createdResources.map((resource) => resource.resourceId));
  const unowned = requested.filter((resourceId) => !owned.has(resourceId));
  if (unowned.length) throw new Error(`Cleanup rejected unowned resources: ${unowned.join(", ")}.`);
  return {
    ok: true as const,
    grantId: grant.id,
    invocationId: grant.invocationId,
    authorizedResourceIds: requested,
    execution: "not-performed" as const,
  };
}

export function revokeWorkflowInvocationGrant(grantId: string) {
  const now = new Date().toISOString();
  const store = updateDurableJsonStore(storeOptions, (current) => {
    const grant = current.grants.find((entry) => entry.id === grantId);
    if (!grant) throw new Error("Workflow invocation grant was not found.");
    return {
      ...current,
      grants: current.grants.map((entry) => entry.id === grantId
        ? { ...entry, state: "revoked" as const, revokedAt: now }
        : entry),
    };
  });
  const { tokenDigest: _tokenDigest, ...grant } = store.grants.find((entry) => entry.id === grantId)!;
  return grant;
}

export function readWorkflowPackageLineageEvidence() {
  const store = readDurableJsonStore(storeOptions);
  return {
    ok: true as const,
    schemaVersion: WORKFLOW_PACKAGE_LINEAGE_SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    grants: store.grants.map(({ tokenDigest: _tokenDigest, ...grant }) => grant),
    security: { plaintextPersisted: false as const, cleanupDeletesOnlyInvocationOwnedResources: true as const },
    executionEnabled: false as const,
    path: STORE_FILE,
  };
}
