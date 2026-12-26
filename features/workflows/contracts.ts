import { z } from "zod";
import { WORKFLOW_PACKAGE_LINEAGE_SCHEMA_VERSION } from "./package-lineage";

export const WORKFLOW_PACKAGE_LINEAGE_ROUTE = {
  route: "/api/workflows/packages/lineage",
  owner: "features/workflows/package-lineage",
  methods: ["GET", "POST"] as const,
  mutationAuthority: "trusted-operator" as const,
  execution: "review-and-grant-only" as const,
  schemaVersion: WORKFLOW_PACKAGE_LINEAGE_SCHEMA_VERSION,
} as const;

const grantScope = z.enum(["invoke", "resource:create", "resource:cleanup-owned"]);
const stringField = z.string().trim().min(1).max(512);

export const workflowPackageLineageRouteRequestSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("review-lineage"), manifest: z.unknown() }).strict(),
  z.object({
    action: z.literal("issue-grant"),
    invocationId: stringField.max(160),
    actorId: stringField,
    workspaceId: stringField,
    lineage: z.unknown(),
    scopes: z.array(grantScope).min(1).max(3),
    ttlMinutes: z.number().finite().optional(),
  }).strict(),
  z.object({
    action: z.literal("authorize"),
    token: stringField.max(128),
    invocationId: stringField.max(160),
    actorId: stringField,
    workspaceId: stringField,
    closureDigest: z.string().regex(/^[a-f0-9]{64}$/u),
    destinationDigest: z.string().regex(/^[a-f0-9]{64}$/u),
    scope: grantScope,
  }).strict(),
  z.object({
    action: z.literal("record-created-resources"),
    grantId: stringField.max(200),
    invocationId: stringField.max(160),
    resourceIds: z.array(stringField.max(240)).min(1).max(1000),
  }).strict(),
  z.object({
    action: z.literal("cleanup-plan"),
    grantId: stringField.max(200),
    invocationId: stringField.max(160),
    resourceIds: z.array(stringField.max(240)).max(1000),
  }).strict(),
  z.object({ action: z.literal("revoke-grant"), grantId: stringField.max(200) }).strict(),
]);

export type WorkflowPackageLineageRouteRequest = z.infer<typeof workflowPackageLineageRouteRequestSchema>;
