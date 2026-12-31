import type {IdentityReason} from "../features/benchmark/stock-failure";
import {EndpointRefreshConflict} from "../features/runtime/user-managed-endpoints";

// Never derive a public reason from an exception message or a provider field.
export class InventoryConflict extends EndpointRefreshConflict {
  constructor(readonly reason:IdentityReason,message="Unconfirmed inventory model"){
    super(message);
  }
}

export function inventoryConflictReason(error:unknown):IdentityReason {
  return error instanceof InventoryConflict?error.reason:"identity-unknown";
}
