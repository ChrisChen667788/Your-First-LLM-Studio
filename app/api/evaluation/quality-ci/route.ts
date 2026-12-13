import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyUpgradeQuality, UpgradeVerificationError } from "@/features/evaluation/upgrade-quality-ci";

import {
  evaluateQualityCiGate,
  readQualityCiGateEvidence,
  runQualityCiGateRehearsal,
} from "@/features/evaluation/quality-ci-gate";
import {
  bindQualityCiToRealArtifacts,
  readQualityArtifactBindingEvidence,
} from "@/features/evaluation/quality-artifact-binding";
import {
  assertTrustedOperatorRequest,
  OperatorAuthorizationError,
} from "@/features/security/operator-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    ...readQualityCiGateEvidence(),
    artifactBinding: readQualityArtifactBindingEvidence(),
  });
}

const requiredText = z.string().regex(/\S/);
const binary = z.union([z.literal(0), z.literal(1)]);
const legacyInput = z.strictObject({
  baselineId: requiredText,
  candidateId: requiredText,
  manifest: z.strictObject({
    modelDigest: requiredText, adapterDigest: requiredText, datasetDigest: requiredText,
    promptDigest: requiredText, scorerVersion: requiredText, judgeVersion: requiredText,
  }),
  runs: z.array(z.strictObject({
    seed: z.int(), baseline: z.array(z.number()).min(1), candidate: z.array(z.number()).min(1),
  })).min(1),
  judgeCalibration: z.strictObject({
    reference: z.array(binary), predicted: z.array(binary), minimumAgreement: z.number().min(0).max(1),
  }),
  minimumDelta: z.number(),
  minimumSeeds: z.int().positive().optional(),
  minimumSamples: z.int().positive().optional(),
  expectedDecisionDigest: requiredText,
});

// The existing decision digest serializes nested fields in caller order.
// Validate without reordering the payload of a previously sealed calculation.
function isLegacyInput(body: unknown): body is z.infer<typeof legacyInput> {
  return legacyInput.safeParse(body).success;
}

function invalid() {
  return NextResponse.json({ ok: false, error: "请核对质量检查的操作和参数。" }, { status: 400 });
}

export async function POST(request: Request) {
  try {
    assertTrustedOperatorRequest(request);
    if (request.headers.get("sec-fetch-site") === "cross-site")
      throw new OperatorAuthorizationError("请从本机工作台提交质量检查。");
    const body: unknown = await request.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) return invalid();
    if ("action" in body && body.action === "verify-upgrade") {
      if (Object.keys(body).length !== 2 || !("upgradeId" in body)) return invalid();
      const receipt = verifyUpgradeQuality(body.upgradeId);
      const ok = receipt.status === "pass";
      return NextResponse.json({ ok, receipt }, { status: ok ? 200 : 422 });
    }
    if ("action" in body && Object.keys(body).length !== 1) return invalid();
    if ("action" in body && body.action === "bind-artifacts") {
      const receipt = bindQualityCiToRealArtifacts();
      return NextResponse.json(
        {
          ok: receipt.status === "pass",
          receipt,
          evidence: readQualityArtifactBindingEvidence(),
        },
        { status: receipt.status === "pass" ? 200 : 422 },
      );
    }
    let receipt;
    if ("action" in body && body.action === "rehearse") receipt = runQualityCiGateRehearsal();
    else if (isLegacyInput(body)) receipt = evaluateQualityCiGate(body);
    else return invalid();
    return NextResponse.json(
      { ok: receipt.status === "pass", receipt, evidence: readQualityCiGateEvidence() },
      { status: receipt.status === "pass" ? 200 : receipt.status === "invalid" ? 400 : 422 },
    );
  } catch (error) {
    if (error instanceof OperatorAuthorizationError || error instanceof UpgradeVerificationError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    }
    return NextResponse.json({ ok: false, error: "质量检查暂时不可用，请核对本地记录。" }, { status: 500 });
  }
}
