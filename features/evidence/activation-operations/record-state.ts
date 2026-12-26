import type { ActivationLedger } from "@/features/evidence/activation-intake/contracts";
import { verifyActivationEnvelope, type IntakeContext } from "@/features/evidence/activation-intake/verify";

export function classifyActivationRecords(ledger: ActivationLedger, context: IntakeContext, now: number) {
  const revoked = new Set(ledger.records.flatMap(({ envelope }) => envelope.kind === "revocation" ? [envelope.body.targetEnvelopeDigest] : []));
  const superseded = new Set(ledger.records.flatMap(({ envelope }) => envelope.kind === "observation" && envelope.body.supersedesDigest ? [envelope.body.supersedesDigest] : []));
  return ledger.records.map((record) => {
    let status: "current" | "expired" | "revoked" | "superseded" | "invalid" = "current";
    if (revoked.has(record.digest)) status = "revoked";
    else if (superseded.has(record.digest)) status = "superseded";
    else {
      try { verifyActivationEnvelope(record.envelope, context, now); }
      catch { status = Date.parse(record.envelope.expiresAt) <= now ? "expired" : "invalid"; }
    }
    return { record, status };
  });
}
