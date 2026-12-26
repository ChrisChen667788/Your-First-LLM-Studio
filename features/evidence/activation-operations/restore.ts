import { verifyLedgerHistory } from "@/features/evidence/activation-intake/ledger";
import { verifyActivationEnvelope } from "@/features/evidence/activation-intake/verify";
import { operationsSha256, validateActivationTrustSnapshot } from "./canonical";
import { ActivationOperationsError, operationsExportSchema, operationsStoreSchema, type ActivationOperationsStore } from "./contracts";
import type { createActivationOperationsService } from "./service";

type State = ReturnType<ReturnType<typeof createActivationOperationsService>["readState"]>;
const deny = () => { throw new ActivationOperationsError("ledger-invalid", 400); };

export function prepareOperationsRestore(input: unknown, state: State, expectedRevision: number, now = Date.now()) {
  if (expectedRevision !== state.operations.revision) throw new ActivationOperationsError("revision-conflict", 409);
  const parsed = operationsExportSchema.safeParse(input);
  if (!parsed.success) throw new ActivationOperationsError("schema-invalid", 400);
  const bundle = input as typeof parsed.data;
  const { exportDigest, ...core } = bundle;
  if (exportDigest !== operationsSha256(JSON.stringify(core)) || Date.parse(bundle.capturedAt) > now || !validateActivationTrustSnapshot(bundle.trustSnapshot)) deny();
  if (bundle.trustSnapshot.snapshotDigest !== state.snapshot.snapshotDigest || bundle.policy.policyDigest !== state.policy.policyDigest ||
    JSON.stringify(bundle.policy) !== JSON.stringify(state.policy)) throw new ActivationOperationsError("policy-invalid", 409);
  verifyLedgerHistory(bundle.ledger, state.context);
  // The intake ledger is authoritative. An operations backup cannot add or rewrite signed intake.
  if (!bundle.ledger.records.every((entry) => state.ledger.records.some((current) => JSON.stringify(current) === JSON.stringify(entry))) ||
    !bundle.ledger.quarantines.every((entry) => state.ledger.quarantines.some((current) => JSON.stringify(current) === JSON.stringify(entry)))) deny();
  for (const rows of [bundle.operations.rotations, bundle.operations.quarantineCases, bundle.operations.decisionAdmissions, bundle.operations.exportReceipts]) {
    if (new Set(rows.map((entry) => entry.id)).size !== rows.length) deny();
  }
  if (new Set(bundle.operations.rotations.map((entry) => entry.manifestDigest)).size !== bundle.operations.rotations.length ||
    new Set(bundle.operations.decisionAdmissions.map((entry) => entry.requestId)).size !== bundle.operations.decisionAdmissions.length) deny();
  const recordFor = (digest: string, admittedAt: string) => {
    const record = bundle.ledger.records.find((entry) => entry.digest === digest);
    if (!record || Date.parse(admittedAt) < Date.parse(record.receivedAt) || Date.parse(admittedAt) > Date.parse(bundle.capturedAt)) return deny();
    verifyActivationEnvelope(record.envelope, state.context, Date.parse(admittedAt));
    return record;
  };
  for (const entry of bundle.operations.rotations) {
    const { envelope } = recordFor(entry.envelopeDigest, entry.admittedAt);
    if (envelope.kind !== "rotation" || entry.id !== operationsSha256(`rotation:${entry.envelopeDigest}`) || entry.manifestDigest !== envelope.manifestDigest ||
      entry.predecessorFingerprint !== envelope.body.predecessorFingerprint || entry.successorFingerprint !== envelope.body.successorFingerprint ||
      entry.successorKeyId !== envelope.body.successorKeyId || entry.successorIssuerId !== envelope.body.successorIssuerId) deny();
  }
  for (const entry of bundle.operations.decisionAdmissions) {
    const { envelope } = recordFor(entry.envelopeDigest, entry.admittedAt);
    if (envelope.kind !== "decision" || entry.id !== operationsSha256(`decision:${entry.envelopeDigest}`) || entry.manifestDigest !== envelope.manifestDigest ||
      entry.requestId !== envelope.body.requestId || entry.requestDigest !== envelope.body.requestDigest || entry.decision !== envelope.body.decision) deny();
    if (!state.operations.decisionAdmissions.some((old) => old.id === entry.id)) {
      verifyActivationEnvelope(envelope, state.context, now);
      if (state.ledger.records.some(({ envelope: other }) => other.kind === "revocation" && other.body.targetEnvelopeDigest === entry.envelopeDigest) ||
        !state.projection.manifests.find((manifest) => manifest.digest === entry.manifestDigest)?.eligibleForReview) throw new ActivationOperationsError("not-eligible", 409);
    }
  }
  for (const entry of bundle.operations.quarantineCases) {
    if (!bundle.ledger.quarantines.some((item) => item.id === entry.id && item.manifestDigest === entry.manifestDigest) || Date.parse(entry.updatedAt) > Date.parse(bundle.capturedAt)) deny();
    if (entry.status === "resolved" && !bundle.ledger.records.some(({ digest, envelope }) => digest === entry.resolutionDigest && envelope.kind === "resolution" && envelope.body.quarantineId === entry.id && envelope.manifestDigest === entry.manifestDigest)) deny();
  }
  const merge = <T extends { id: string }>(current: T[], incoming: T[]) => {
    const entries = new Map(current.map((entry) => [entry.id, entry]));
    for (const entry of incoming) {
      const existing = entries.get(entry.id);
      if (existing && JSON.stringify(existing) !== JSON.stringify(entry)) throw new ActivationOperationsError("conflict", 409);
      entries.set(entry.id, entry);
    }
    return [...entries.values()];
  };
  // Claims are local leases, so incoming backups cannot seize ownership or overwrite newer cases.
  const cases = new Map(state.operations.quarantineCases.map((entry) => [entry.id, entry]));
  for (const entry of bundle.operations.quarantineCases) if (!cases.has(entry.id)) cases.set(entry.id, { ...entry, status: "open", claimedBy: null, leaseUntil: null, resolutionDigest: null });
  const candidate: ActivationOperationsStore = {
    ...state.operations, revision: expectedRevision + 1,
    rotations: merge(state.operations.rotations, bundle.operations.rotations),
    decisionAdmissions: merge(state.operations.decisionAdmissions, bundle.operations.decisionAdmissions),
    quarantineCases: [...cases.values()],
    exportReceipts: merge(state.operations.exportReceipts, bundle.operations.exportReceipts).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)).slice(-100),
  };
  if (!operationsStoreSchema.safeParse(candidate).success) throw new ActivationOperationsError("capacity-exceeded", 413);
  if (new Set(candidate.rotations.map((entry) => entry.manifestDigest)).size !== candidate.rotations.length ||
    new Set(candidate.decisionAdmissions.map((entry) => entry.requestId)).size !== candidate.decisionAdmissions.length) throw new ActivationOperationsError("conflict", 409);
  const additions = { rotations: candidate.rotations.length - state.operations.rotations.length,
    cases: candidate.quarantineCases.length - state.operations.quarantineCases.length,
    decisions: candidate.decisionAdmissions.length - state.operations.decisionAdmissions.length };
  return { candidate, preview: { ok: true as const, exportDigest, revision: expectedRevision, stateDigest: state.projection.stateDigest,
    additions, distributionStatus: "hold" as const, productionStatus: "blocked" as const } };
}
