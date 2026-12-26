import { z } from "zod";
import { EVIDENCE_COLLECTION_SOURCE_MILESTONES as milestones } from "@/features/evidence/collection-catalog";
import { EXTERNAL_EVIDENCE_ACTIVATION_STAGES as stages } from "@/features/evidence/external-activation";
import { ActivationOperationsError, operationsDigestSchema } from "./contracts";
import { classifyActivationRecords } from "./record-state";
import type { createActivationOperationsService } from "./service";

const offset = z.coerce.number().int().min(0).max(10000).default(0);
export const reviewQuerySchema = z.strictObject({
  search: z.string().trim().max(128).default(""),
  status: z.enum(["all", "eligible", "blocked", "expired"]).default("all"),
  offset, limit: z.coerce.number().int().min(1).max(50).default(10),
  manifestDigest: operationsDigestSchema.optional(),
  recordOffset: offset,
  recordStatus: z.enum(["all", "current", "expired", "revoked", "superseded", "invalid"]).default("all"),
  kind: z.enum(["all", "observation", "decision", "rotation", "revocation", "resolution"]).default("all"),
  caseStatus: z.enum(["all", "open", "claimed", "resolved"]).default("all"),
});
type State = ReturnType<ReturnType<typeof createActivationOperationsService>["readState"]>;

export function buildActivationReview(state: State, input: unknown = {}, now = Date.now()) {
  const parsed = reviewQuerySchema.safeParse(input);
  if (!parsed.success) throw new ActivationOperationsError("schema-invalid", 400);
  const query = parsed.data;
  const search = query.search.toLowerCase();
  const all = state.projection.manifests.map((manifest) => ({
    ...manifest,
    expiresAt: state.context.manifests.find((entry) => entry.manifestDigest === manifest.digest)!.expiresAt,
    status: !manifest.current ? "expired" as const : manifest.eligibleForReview ? "eligible" as const : "blocked" as const,
  })).sort((a, b) => a.id.localeCompare(b.id) || a.digest.localeCompare(b.digest));
  const filtered = all.filter((entry) => (query.status === "all" || entry.status === query.status) &&
    (!search || entry.id.toLowerCase().includes(search) || entry.digest.includes(search)));
  const selected = query.manifestDigest ? all.find((entry) => entry.digest === query.manifestDigest) : null;
  if (query.manifestDigest && !selected) throw new ActivationOperationsError("case-not-found", 404);
  const scoped = selected ? classifyActivationRecords(state.ledger, state.context, now)
    .filter(({ record }) => record.envelope.manifestDigest === selected.digest) : [];
  const records = scoped.filter(({ record, status }) => (query.recordStatus === "all" || status === query.recordStatus) &&
    (query.kind === "all" || record.envelope.kind === query.kind))
    .sort((a, b) => b.record.receivedAt.localeCompare(a.record.receivedAt) || a.record.digest.localeCompare(b.record.digest));
  const current = scoped.filter((entry) => entry.status === "current");
  const stageCoverage = stages.filter((stage) => !["observer-attestation", "receipt-verification"].includes(stage))
    .map((stage) => ({ stage, present: current.some(({ record: { envelope } }) => envelope.kind === "observation" && envelope.body.stage === stage) }));
  const domainCoverage = milestones.map((milestone) => {
    const observations = current.filter(({ record: { envelope } }) => envelope.kind === "observation" && envelope.body.sourceMilestone === milestone);
    const issuers = (stage: string) => [...new Set(observations.filter(({ record: { envelope } }) => envelope.kind === "observation" && envelope.body.stage === stage).map(({ record }) => record.envelope.issuerId))].sort();
    return { milestone, observers: issuers("observer-attestation"), verifiers: issuers("receipt-verification"), covered: selected?.coveredMilestones.includes(milestone) ?? false };
  });
  return {
    ok: true as const, configured: true as const, schemaVersion: "evidence.activation-review.v1" as const,
    revision: state.operations.revision, ledgerRevision: state.ledger.revision, stateDigest: state.projection.stateDigest,
    totals: { manifests: all.length, eligible: all.filter((entry) => entry.status === "eligible").length, blocked: all.filter((entry) => entry.status === "blocked").length, expired: all.filter((entry) => entry.status === "expired").length },
    page: { offset: query.offset, limit: query.limit, total: filtered.length, hasMore: query.offset + query.limit < filtered.length },
    manifests: filtered.slice(query.offset, query.offset + query.limit),
    selected: selected ? { ...selected, stageCoverage, domainCoverage,
      conflicts: state.projection.conflicts.filter((entry) => entry.scope.startsWith(`${selected.digest}:`)),
      quarantineCases: state.projection.quarantineCases.filter((entry) => entry.manifestDigest === selected.digest && (query.caseStatus === "all" || entry.status === query.caseStatus)),
      admissions: state.projection.decisionAdmissions.filter((entry) => entry.manifestDigest === selected.digest),
      records: records.slice(query.recordOffset, query.recordOffset + query.limit).map(({ record, status }) => ({
        digest: record.digest, id: record.envelope.id, kind: record.envelope.kind, issuerId: record.envelope.issuerId,
        receivedAt: record.receivedAt, expiresAt: record.envelope.expiresAt, status, body: record.envelope.body,
      })),
      recordPage: { offset: query.recordOffset, total: records.length, hasMore: query.recordOffset + query.limit < records.length },
    } : null,
    distributionStatus: "hold" as const, productionStatus: "blocked" as const,
  };
}
export type ActivationReview = Omit<ReturnType<typeof buildActivationReview>, "configured" | "stateDigest"> & {
  configured: boolean; stateDigest: string | null; configurationCode?: string;
};
