import { NextResponse } from "next/server";
import {
  authorizeExtensionPermission,
  authorizeWorkspaceSkillPermission,
  grantExtensionPermission,
  grantWorkspaceSkillPermission,
  readExtensionPermissionGrantEvidence,
  rehearseExtensionPermissionGrants,
  revokeExtensionGrant,
} from "@/features/extensions/permission-grants";
import type { ExtensionManifest, ExtensionPermission } from "@/features/extensions/registry";
import { assertTrustedOperatorRequest, operatorAuthorizationStatus } from "@/features/security/operator-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(readExtensionPermissionGrantEvidence());
}

export async function POST(request: Request) {
  try {
    assertTrustedOperatorRequest(request);
    const body = await request.json().catch(() => ({})) as Record<string, unknown>;
    if (body.action === "grant") {
      const grant = grantExtensionPermission({ extensionId: String(body.extensionId || ""),
        permission: body.permission as ExtensionPermission, resourceScope: String(body.resourceScope || ""),
        confirmed: body.confirmed === true, expiresAt: typeof body.expiresAt === "string" ? body.expiresAt : undefined });
      return NextResponse.json({ ok: true, grant, evidence: readExtensionPermissionGrantEvidence() }, { status: 201 });
    }
    if (body.action === "grant-skill") {
      const grant = grantWorkspaceSkillPermission({ manifest: body.manifest as ExtensionManifest,
        permission: body.permission as ExtensionPermission, workspaceId: String(body.workspaceId || ""),
        confirmed: body.confirmed === true, expiresAt: String(body.expiresAt || "") });
      return NextResponse.json({ ok: true, grant, evidence: readExtensionPermissionGrantEvidence() }, { status: 201 });
    }
    if (body.action === "revoke") {
      return NextResponse.json({ ok: true, grant: revokeExtensionGrant(String(body.grantId || "")),
        evidence: readExtensionPermissionGrantEvidence() });
    }
    if (body.action === "authorize") {
      return NextResponse.json({ ok: true, allowed: authorizeExtensionPermission({
        extensionId: String(body.extensionId || ""), permission: body.permission as ExtensionPermission,
        resourceScope: String(body.resourceScope || ""),
      }) });
    }
    if (body.action === "authorize-skill") {
      return NextResponse.json({ ok: true, allowed: authorizeWorkspaceSkillPermission({
        extensionId: String(body.extensionId || ""), permission: body.permission as ExtensionPermission,
        workspaceId: String(body.workspaceId || ""), packageDigest: String(body.packageDigest || ""),
      }) });
    }
    if (body.action !== "rehearse") return NextResponse.json({ ok: false, error: "Unsupported action." }, { status: 400 });
    const receipt = rehearseExtensionPermissionGrants();
    return NextResponse.json({ ok: receipt.status === "pass", receipt, evidence: readExtensionPermissionGrantEvidence() },
      { status: receipt.status === "pass" ? 200 : 422 });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "Extension permission action failed." },
      { status: operatorAuthorizationStatus(error) });
  }
}
