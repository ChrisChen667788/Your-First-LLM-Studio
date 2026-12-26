import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { useAgentSessionHydration } from "@/features/agent/session-hydration";
import { flattenTurns, type StoredAgentSession } from "@/features/agent/session-model";
import type { AgentSessionSnapshotPayload } from "@/features/agent/session-persistence";

const requests: Array<(response: Response) => void> = [];
const events: string[] = [];
const root = createRoot(document.getElementById("root")!);
const timestamp = "2026-09-21T00:00:00Z";

export const controls = {
  requests,
  events,
  unmount: () => root.unmount(),
  finish(index: number, ok = true, payload?: AgentSessionSnapshotPayload) {
    requests[index](Response.json(payload || {
      sessions: [], preferences: null, activeSessionId: "hydration-fixture", updatedAt: timestamp,
    }, { status: ok ? 200 : 503 }));
  },
};
declare global {
  interface Window { hydrationFixture: typeof controls }
}
window.hydrationFixture = controls;
window.fetch = async (url) => {
  if (url !== "/api/agent/sessions") throw new Error(`Unexpected fetch: ${url}`);
  return new Promise<Response>((resolve) => requests.push(resolve));
};

function Harness() {
  const [savedSessions, setSavedSessions] = useState<StoredAgentSession[]>([]);
  const [restored, setRestored] = useState<StoredAgentSession | null>(null);
  const [ready, setReady] = useState(false);
  const [sync, setSync] = useState("");
  const [revision, setRevision] = useState(0);
  const [restoredRevision, setRestoredRevision] = useState(-1);
  // Every render changes these callbacks, as changing workbench inputs can do.
  useAgentSessionHydration({
    savedSessions,
    setSavedSessions,
    restoreSession: (session) => {
      events.push("restore");
      setRestored(session);
      setRestoredRevision(revision);
    },
    applyHydratedWorkbenchPreferences: () => { events.push("preferences"); },
    setPreferencesReady: (value) => { events.push("ready"); setReady(value); },
    setServerSessionSyncState: setSync,
    setServerSnapshotUpdatedAt: () => { events.push("snapshot"); },
    setSessionSyncConflict: () => { events.push("conflict"); },
    setRuntimeLastSwitchMsByTarget: () => { events.push("runtime-ms"); },
    setRuntimeLastSwitchAtByTarget: () => { events.push("runtime-at"); },
  });
  useEffect(() => {
    if (savedSessions.length) setRevision((value) => value + 1);
  }, [savedSessions]);
  return <>
    <button onClick={() => setRevision((value) => value + 1)}>Rerender</button>
    <pre id="state">{JSON.stringify({
      savedCount: savedSessions.length, ready, sync, revision, restoredRevision,
      targetId: restored?.selectedTargetId, turns: restored?.turns,
      replay: restored ? flattenTurns(restored.turns) : [],
    })}</pre>
  </>;
}

root.render(location.search.includes("strict") ? <StrictMode><Harness /></StrictMode> : <Harness />);
