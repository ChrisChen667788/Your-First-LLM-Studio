import { NextResponse } from "next/server";
import { resolveTargetWithMode } from "@/lib/agent/providers";
import { decideAgentRequestAdmission, type AgentInputModality } from "@/features/agent/request-admission";
import type { AgentDecodeProfile } from "@/lib/agent/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MODALITIES = new Set<AgentInputModality>(["text", "image", "audio", "video"]);

export async function POST(request: Request) {
  try {
    const body = await request.json() as Record<string, unknown>;
    if (!body || Array.isArray(body) || Object.keys(body).some((key) => !["targetId", "model", "modalities", "maxOutputTokens", "decodeProfile"].includes(key))) {
      return NextResponse.json({ ok: false, error: "Only targetId, model, modalities, maxOutputTokens and decodeProfile are accepted." }, { status: 400 });
    }
    if (typeof body.targetId !== "string" || !body.targetId.trim() || body.targetId.length > 128) {
      return NextResponse.json({ ok: false, error: "targetId is required." }, { status: 400 });
    }
    if (body.model !== undefined && (typeof body.model !== "string" || !body.model.trim() || body.model.length > 256)) {
      return NextResponse.json({ ok: false, error: "model must be a non-empty exact model id." }, { status: 400 });
    }
    if (body.decodeProfile !== undefined && body.decodeProfile !== "interactive" && body.decodeProfile !== "long") {
      return NextResponse.json({ ok: false, error: "decodeProfile must be interactive or long." }, { status: 400 });
    }
    if (body.modalities !== undefined && (!Array.isArray(body.modalities) || body.modalities.length > 4 || body.modalities.some((modality) => typeof modality !== "string" || !MODALITIES.has(modality as AgentInputModality)))) {
      return NextResponse.json({ ok: false, error: "modalities must contain text, image, audio or video." }, { status: 400 });
    }

    const target = resolveTargetWithMode(body.targetId, "standard");
    const decision = decideAgentRequestAdmission({
      target,
      modalities: body.modalities as AgentInputModality[] | undefined,
      maxOutputTokens: typeof body.maxOutputTokens === "number" ? body.maxOutputTokens : undefined,
      decodeProfile: body.decodeProfile as AgentDecodeProfile | undefined,
    });
    if (typeof body.maxOutputTokens !== "undefined" && typeof body.maxOutputTokens !== "number") {
      decision.reasons.push("maxOutputTokens must be an integer.");
      decision.ok = false;
    }
    if (typeof body.model === "string" && body.model !== target.resolvedModel) {
      decision.reasons.push(`Requested model does not match the configured exact model ${target.resolvedModel}.`);
      decision.ok = false;
    }
    return NextResponse.json(decision, { status: decision.ok ? 200 : 422 });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "Provider request decision failed." }, { status: 400 });
  }
}
