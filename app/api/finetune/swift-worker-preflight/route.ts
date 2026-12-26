import { NextResponse } from "next/server";
import {
  parseSwiftWorkerSafetyPreflightInput,
  preflightSwiftWorkerSafety,
} from "@/features/finetune/swift-worker-safety";
import type { FineTuneSwiftWorkerPreflightRequest } from "@/features/finetune/contracts";
import {
  assertTrustedOperatorRequest,
  operatorAuthorizationStatus,
} from "@/features/security/operator-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_REQUEST_BYTES = 64 * 1024;

async function readJsonBounded(request: Request) {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_REQUEST_BYTES) {
    throw Object.assign(new Error("SWIFT preflight request exceeds 64 KiB."), { status: 413 });
  }
  if (!request.body) return {};
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_REQUEST_BYTES) {
        await reader.cancel().catch(() => undefined);
        throw Object.assign(new Error("SWIFT preflight request exceeds 64 KiB."), { status: 413 });
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  try {
    return JSON.parse(Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)), size).toString("utf8")) as unknown;
  } catch {
    throw Object.assign(new Error("SWIFT preflight request must be valid JSON."), { status: 400 });
  }
}

export async function POST(request: Request) {
  try {
    assertTrustedOperatorRequest(request);
    const input: FineTuneSwiftWorkerPreflightRequest = parseSwiftWorkerSafetyPreflightInput(await readJsonBounded(request));
    const report = await preflightSwiftWorkerSafety(input);
    return NextResponse.json(report, { status: report.ok ? 200 : 422 });
  } catch (error) {
    const candidate = error as { status?: unknown };
    const status = typeof candidate.status === "number"
      ? candidate.status
      : operatorAuthorizationStatus(error);
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "SWIFT worker preflight failed." }, { status });
  }
}
