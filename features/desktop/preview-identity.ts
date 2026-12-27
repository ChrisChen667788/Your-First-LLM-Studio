import { readFileSync } from "node:fs";

// Only the identifier is public. Do not forward local install paths or the manifest.
export function readPreviewIdentity(file = process.env.FIRST_LLM_DESKTOP_RELEASE_MANIFEST) {
  if (!file) return null;
  try {
    const value = JSON.parse(readFileSync(file, "utf8"));
    if (value.schemaVersion !== "desktop.embedded-release-manifest.v1" ||
        !value.package?.embeddedApp || typeof value.buildId !== "string" ||
        !/^[0-9a-f]{16}$/.test(value.buildId) ||
        typeof value.version !== "string" || !/^\d+\.\d+\.\d+(?:-dev\.[1-9]\d*)?-decision-preview$/.test(value.version)) return null;
    return { version: value.version as string, buildId: value.buildId as string };
  } catch {
    return null;
  }
}
