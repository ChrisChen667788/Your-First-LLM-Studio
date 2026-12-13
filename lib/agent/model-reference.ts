import { createHash } from "node:crypto";

// A digest identifies the runtime's resolved load reference. It does not hash model weights.
export function modelReferenceDigest(reference: string) {
  return createHash("sha256").update(reference).digest("hex");
}
