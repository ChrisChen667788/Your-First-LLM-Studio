import { generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { EVIDENCE_COLLECTION_SOURCE_MILESTONES as milestones } from "@/features/evidence/collection-catalog";
import { createExternalEvidenceActivationDecisionRequest, createExternalEvidenceActivationManifest, EXTERNAL_EVIDENCE_ACTIVATION_STAGES as stages } from "@/features/evidence/external-activation";
import { activationSigningBytes, sha256 } from "@/features/evidence/activation-intake/verify";
import { parseActivationTrust, publicKeyFingerprint } from "@/features/evidence/activation-intake/trust";
import type { SignedActivationEnvelope } from "@/features/evidence/activation-intake/contracts";
import { createActivationLedgerStore } from "@/features/evidence/activation-intake/store";
import { createActivationIntakeService } from "@/features/evidence/activation-intake/service";
import { createActivationOperationsPolicy, buildActivationTrustSnapshot } from "@/features/evidence/activation-operations/canonical";
import { emptyOperationsPolicy } from "@/features/evidence/activation-operations/contracts";
import { createActivationOperationsStore } from "@/features/evidence/activation-operations/store";
import { createActivationOperationsService } from "@/features/evidence/activation-operations/service";
export const digest = (value: string) => sha256(value);

export function fixture() {
  const now = Date.now(); const iso = (offset: number) => new Date(now + offset).toISOString();
  const roles = ["authority", "authority", "observer", "verifier", "decision"] as const;
  const pairs = roles.map(() => generateKeyPairSync("ed25519"));
  const trust = parseActivationTrust({ schemaVersion: "evidence.activation-trust.v1", audience: "operations-acceptance", keys: roles.map((role, index) => {
    const pem = pairs[index].publicKey.export({ type: "spki", format: "pem" }).toString();
    return { issuerId: index < 2 ? `issuer-authority-${index + 1}` : `issuer-${role}`, keyId: `operations-key-${index + 1}`, role, publicKeyPem: pem, fingerprint: publicKeyFingerprint(pem), status: "active", notBefore: iso(-60_000), notAfter: iso(7 * 86_400_000), stages: [...stages], milestones: [...milestones] };
  }) });
  const manifest = createExternalEvidenceActivationManifest({ id: "operations-manifest-001", relayConfigurationId: "operations-relay-001", relayConfigurationDigest: digest("relay"), handoffId: "operations-handoff-001", handoffDigest: digest("handoff"), authorityId: trust.keys[0].issuerId, authorityKeyFingerprint: trust.keys[0].fingerprint, activationPolicyDigest: digest("policy"), requiredStages: [...stages], requestedAt: iso(-10_000), expiresAt: iso(3_600_000) });
  const request = createExternalEvidenceActivationDecisionRequest({ id: "operations-request-001", idempotencyKey: "operations-request-key-001", manifestId: manifest.id, manifestDigest: manifest.manifestDigest, reconciliationDigest: digest("reconciliation"), decisionAuthorityId: trust.keys[4].issuerId, decisionAuthorityKeyFingerprint: trust.keys[4].fingerprint, requestedAt: iso(-10_000), expiresAt: iso(1_800_000) });
  const context = { trust, manifests: [manifest], decisionRequests: [request] };
  const snapshot = buildActivationTrustSnapshot(trust, iso(-1_000));
  const policy = createActivationOperationsPolicy({ ...emptyOperationsPolicy({ audience: trust.audience, trustSnapshotDigest: snapshot.snapshotDigest }), policyDigest: undefined });
  function seal(envelope: SignedActivationEnvelope, index: number) { return { ...envelope, signature: sign(null, activationSigningBytes(envelope), pairs[index].privateKey).toString("base64") }; }
  function envelope(index = 0, partial: Partial<SignedActivationEnvelope> = {}) { return seal({ schemaVersion: "evidence.activation-envelope.v1", kind: "observation", id: `operations-envelope-${randomUUID()}`, issuerId: trust.keys[index].issuerId, keyId: trust.keys[index].keyId, audience: trust.audience, manifestDigest: manifest.manifestDigest, issuedAt: iso(-1_000), expiresAt: iso(600_000), nonce: randomUUID(), body: { stage: "authority-discovery", sourceMilestone: null, evidenceDigest: digest("evidence"), supersedesDigest: null }, signature: "", ...partial } as SignedActivationEnvelope, index); }
  function complete() { return [...stages.filter((stage) => !["observer-attestation", "receipt-verification"].includes(stage)).map((stage) => envelope(0, { body: { stage, sourceMilestone: null, evidenceDigest: digest(stage), supersedesDigest: null } })), ...milestones.flatMap((milestone) => [envelope(2, { body: { stage: "observer-attestation", sourceMilestone: milestone, evidenceDigest: digest(milestone), supersedesDigest: null } }), envelope(3, { body: { stage: "receipt-verification", sourceMilestone: milestone, evidenceDigest: digest(milestone), supersedesDigest: null } })])]; }
  function rotation() { return envelope(0, { kind: "rotation", body: { predecessorFingerprint: trust.keys[0].fingerprint, successorIssuerId: trust.keys[1].issuerId, successorKeyId: trust.keys[1].keyId, successorFingerprint: trust.keys[1].fingerprint, rotationDigest: digest("rotation") } }); }
  function decision() { return envelope(4, { kind: "decision", body: { requestId: request.id, requestDigest: request.requestDigest, decision: "accepted", evidenceDigest: digest("decision") } }); }
  return { now, iso, trust, manifest, request, context, snapshot, policy, envelope, seal, complete, rotation, decision };
}

export function services(f: ReturnType<typeof fixture>, directory = mkdtempSync(path.join(os.tmpdir(), "activation-operations-"))) {
  const ledgerStore = createActivationLedgerStore(path.join(directory, "intake.json"));
  const operationsStore = createActivationOperationsStore(path.join(directory, "operations.json"));
  const contextProvider = () => f.context;
  const policyProvider = () => f.policy;
  const intake = createActivationIntakeService(ledgerStore, contextProvider);
  const operations = createActivationOperationsService(ledgerStore, operationsStore, contextProvider, policyProvider);
  return { directory, ledgerStore, operationsStore, intake, operations };
}
