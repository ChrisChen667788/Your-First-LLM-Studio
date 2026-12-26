import { readPreviewIdentity } from "@/features/desktop/preview-identity";
import { NextResponse } from "next/server";
import { readDesktopFirstRunReadiness } from "@/features/desktop/first-run-readiness";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// This read-only probe must neither launch MLX nor contact a remote provider.
async function localGatewayState() {
  try {
    const base = new URL(process.env.LOCAL_AGENT_BASE_URL || "http://127.0.0.1:4000/v1");
    if (
      !["127.0.0.1", "[::1]", "localhost"].includes(base.hostname) ||
      !["http:", "https:"].includes(base.protocol) ||
      base.username ||
      base.password
    )
      return "unchecked";
    const response = await fetch(new URL("/health", base.origin), {
      signal: AbortSignal.timeout(1200),
      redirect: "error",
      cache: "no-store",
    });
    if (!response.ok) return "offline";
    const result = await response.json();
    if (!result || !("available_models" in result)) return "unchecked";
    return result.runtime_import_error ? "missing-runtime" : "reachable";
  } catch {
    return "offline";
  }
}
export async function GET() {
  return NextResponse.json({ ...readDesktopFirstRunReadiness(), preview: readPreviewIdentity(), gateway: await localGatewayState() });
}
