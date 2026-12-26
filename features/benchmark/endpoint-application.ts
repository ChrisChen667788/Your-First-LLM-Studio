import { probeEndpoint } from "./endpoint-probe";
import { NextResponse } from "next/server";
import {
  discoverUserManagedEndpoint, EndpointRefreshConflict, listUserManagedTargets, readUserManagedEndpoints, removeUserManagedEndpoint,
  type UserManagedEndpoint,
} from "@/features/runtime/user-managed-endpoints";
import { DurableJsonStoreError } from "@/features/persistence/durable-json-store";
import { assertTrustedOperatorRequest, operatorAuthorizationStatus } from "@/features/security/operator-auth";

function catalogResponse(discovered?: UserManagedEndpoint | void) {
  try {
    const endpoints = readUserManagedEndpoints();
    return NextResponse.json({ ok: true, endpoints, targets: listUserManagedTargets(endpoints), discovered });
  } catch (error) {
    if (!(error instanceof DurableJsonStoreError)) throw error;
    return NextResponse.json({ ok: false, error: "Could not read the saved endpoint catalog. Refresh or reconnect the service." },
      { status: 503 });
  }
}

export function GET() { return catalogResponse(); }

async function update(request: Request, mutation: (baseUrl: unknown, protocol?: unknown, revision?: unknown) => Promise<UserManagedEndpoint> | void) {
  try {
    assertTrustedOperatorRequest(request);
    const body = await request.json();
    if (body?.action !== undefined) {
      const origin = request.headers.get("origin");
      if (mutation !== discoverUserManagedEndpoint || body.action !== "check" ||
          request.headers.get("content-type")?.split(";")[0].trim() !== "application/json" ||
          (origin && origin !== new URL(request.url).origin && new URL(origin).host !== request.headers.get("host")))
        return NextResponse.json({ ok: false }, { status: 400 });
      return NextResponse.json({ ok: true, check: await probeEndpoint(body, request.signal) });
    }
    return catalogResponse(await mutation(body?.baseUrl, body?.service, body?.revision));
  } catch (error) {
    if (error instanceof DurableJsonStoreError) {
      const locked = error.code === "store_locked";
      return NextResponse.json({ ok: false, error: locked ? "Endpoint catalog is being updated. Try again." : "Could not read the saved endpoint catalog." },
        { status: locked ? 409 : 503 });
    }
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "Endpoint update failed." },
      { status: error instanceof EndpointRefreshConflict ? 409 : operatorAuthorizationStatus(error) });
  }
}

export async function POST(request: Request) {
  return update(request, discoverUserManagedEndpoint);
}

export async function DELETE(request: Request) {
  return update(request, removeUserManagedEndpoint);
}
