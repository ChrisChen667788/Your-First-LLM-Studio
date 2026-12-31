import assert from "node:assert/strict";
import type { Page } from "playwright";
import { demoLines, ticketWords } from "@/features/agent/triage-intent";
import type { AgentTurn } from "@/features/agent/session-model";

export async function openSession(page: Page, locale: string, sessionId = "session-1") {
  const base = process.env.BENCHMARK_BROWSER_BASE_URL ?? "";
  assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/);
  const lines = demoLines(locale, "main");
  const words = ticketWords(locale);
  const turns: AgentTurn[] = Array.from({ length: 8 }, (_, i) => ({
    id: "t" + (i + 1),
    kind: "chat",
    completion: "complete",
    prompt: lines.find((line) => line.turn === i + 1)?.text ?? "… " + (i + 1),
    response: i === 6 ? words.goal + " · " + words.three : "…",
    targetId: "anthropic-claude",
    targetLabel: "Sample",
    providerLabel: "Sample",
    resolvedModel: "fixture",
    resolvedBaseUrl: "",
    toolRuns:
      i === 6
        ? [
            {
              name: "tickets",
              input: {},
              output: JSON.stringify({ operationId: "10000000-0000-4000-8000-000000000007" }),
            },
          ]
        : [],
  }));
  const t = turns[1];
  turns.push({
    ...t,
    id: "t9",
    replaySource: {
      turnId: t.id,
      includeHistory: true,
      targetId: t.targetId,
      targetMode: "original",
      targetLabel: t.targetLabel,
      response: t.response,
      resolvedModel: t.resolvedModel,
    },
  });
  const updatedAt = "2026-01-02T03:04:05.000Z";
  const sessions = [
    {
      id: sessionId,
      title: "Example",
      updatedAt,
      selectedTargetId: t.targetId,
      turns,
      input: "",
      systemPrompt: "",
      contextWindow: 32768,
      enableTools: false,
      enableRetrieval: false,
      connectionChecksByTargetId: {},
    },
  ];
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("websocket", () => errors.push("socket"));
  await page.addInitScript(
    ({ locale, sessions }) => {
      localStorage.setItem("agent-ui-locale", locale);
      localStorage.setItem("agent-workbench:sessions:v1", JSON.stringify(sessions));
    },
    { locale, sessions },
  );
  await page.route("**/*", async (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      path = url.pathname;
    if (url.origin === base) {
      if (path === "/api/agent/sessions" && ["GET", "PUT"].includes(req.method()))
        return route.fulfill({
          json: {
            schemaVersion: "0.2.1",
            sessions,
            activeSessionId: sessionId,
            preferences: null,
            versions: [],
            updatedAt,
          },
        });
      if (req.method() === "GET") {
        if (
          path.startsWith("/api/") &&
          !/\/(chat|tool|run|generate|complete|execute|invoke|inference)(\/|$)/.test(path)
        )
          return route.fulfill({ status: 503, json: { error: "offline" } });
        if (path === "/agent" || path.startsWith("/_next/") || !path.startsWith("/api/")) return route.continue();
      }
    }
    errors.push(req.method() + " " + path);
    return route.abort();
  });
  await page.goto(base + "/agent", { waitUntil: "networkidle" });
  await page.locator('[data-triage-turn="7"]').waitFor();
  return errors;
}
