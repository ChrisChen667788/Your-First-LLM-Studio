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

async function update(request: Request, mutation: (baseUrl: unknown, protocol?: unknown) => Promise<UserManagedEndpoint> | void) {
  try {
    assertTrustedOperatorRequest(request);
    const body = await request.json();
    return catalogResponse(await mutation(body?.baseUrl, body?.service));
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
