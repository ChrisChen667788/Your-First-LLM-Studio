import { AgentPageShell } from "@/components/agent/AgentPageShell";

import { createHash } from "node:crypto";
import { getLocalAgentDataDir } from "@/lib/agent/data-dir";

export const dynamic = "force-dynamic";

export default function AgentPage() {
  // Scope local bookmarks to this running installation without exposing its paths.
  let triageScope: string | undefined;
  try {
    triageScope = createHash("sha256").update(JSON.stringify([process.cwd(), getLocalAgentDataDir()])).digest("hex");
  } catch {
    // A disconnected data volume must not revive another installation's bookmarks.
  }
  return <AgentPageShell triageScope={triageScope} />;
}
