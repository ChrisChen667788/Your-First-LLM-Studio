import { reviewExternalCopy } from "@/features/models/external-copy-review";
import { NextResponse } from "next/server";
import {
  buildExternalStorageMigrationPlan,
  migrateModelDirectoryToExternalStorage,
  readExternalStorageMigrationEvidence,
  rehearseExternalStorageMigration,
} from "@/features/models/external-storage-migration";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  const url = new URL(request.url);
  return NextResponse.json({
    ...readExternalStorageMigrationEvidence(),
    requestedPlan: buildExternalStorageMigrationPlan({
      sourcePath: url.searchParams.get("sourcePath") || undefined,
      destinationRoot: url.searchParams.get("destinationRoot") || undefined,
    }),
  });
}
export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    if (body.action === "inspect-copy" || body.action === "repair-copy") {
      const approved = body.action === "repair-copy";
      if (
        approved &&
        (body.operatorApproved !== true ||
          typeof body.scan !== "string" ||
          !body.scan)
      )
        throw Error("请先检查并确认要修复的文件。");
      const review = await reviewExternalCopy(
        String(body.receiptId || ""),
        approved ? String(body.scan) : undefined,
      );
      return NextResponse.json({ ok: true, review });
    }
    const receipt =
      body.action === "physical-migration"
        ? migrateModelDirectoryToExternalStorage({
            sourcePath:
              typeof body.sourcePath === "string" ? body.sourcePath : undefined,
            destinationRoot:
              typeof body.destinationRoot === "string"
                ? body.destinationRoot
                : undefined,
            operatorApproved: body.operatorApproved === true,
            expectedSourceDigest:
              typeof body.expectedSourceDigest === "string"
                ? body.expectedSourceDigest
                : undefined,
            removeSourceAfterVerification:
              body.removeSourceAfterVerification === true,
            destructiveApproval:
              typeof body.destructiveApproval === "string"
                ? body.destructiveApproval
                : undefined,
          })
        : rehearseExternalStorageMigration();
    return NextResponse.json(
      {
        ok: receipt.status === "pass",
        receipt,
        evidence: readExternalStorageMigrationEvidence(),
      },
      { status: receipt.status === "pass" ? 200 : 422 },
    );
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error:
          error instanceof Error
            ? error.message
            : "External storage migration failed.",
      },
      { status: 400 },
    );
  }
}
