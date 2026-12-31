import assert from "node:assert/strict";

import test from "node:test";
import { chromium, webkit, type Locator } from "playwright";
import { APP_LOCALES } from "@/lib/i18n";
import { createPortablePlan, portableTasks, portableKey } from "@/features/benchmark/portable-sheet";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

const base = process.env.BENCHMARK_BROWSER_BASE_URL ?? "http://127.0.0.1:3011";
const file = (name: string, text: string) => ({ name, mimeType: "application/json", buffer: Buffer.from(text) });
const plan = createPortablePlan(
  {
    scenario: "HiddenDesk",
    draft: null,
    at: null,
    tasks: [
      {
        prompt: "Find the number on the parcel label",
        source: "PrivateLocation",
        exact: false,
        critical: true,
        fields: [
          { key: "code", type: "string", value: "007" },
          { key: "count", type: "number", value: "12" },
        ],
      },
    ],
  },
  [1],
  "en",
  "session991",
);
const id = "SensitiveRun";
const valid = '{"code":"007","count":12}';
const message = (...text: string[]) => ({
  id: "m1",
  type: "message",
  role: "assistant",
  content: text.map((text) => ({ type: "output_text", text })),
});
const response = (...output: object[]) => ({
  id,
  object: "response",
  status: "completed",
  metadata: { custom_id: plan.tasks[0].id },
  output,
});
const events = [
  { type: "response.created", sequence_number: 0, response_id: id },
  {
    type: "response.output_text.delta",
    sequence_number: 1,
    item_id: "m1",
    output_index: 0,
    content_index: 0,
    delta: valid,
  },
  { type: "response.completed", sequence_number: 2, response: response(message("{}")) },
]
  .map((e) => "data: " + JSON.stringify(e))
  .join("\n\n");

test("11–20 · inspect assistant segments and locate an inconsistent final event by keyboard", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const labels = new Set<string>();
  for (const locale of APP_LOCALES) {
    const page = await browser.newPage({
      locale,
      viewport: { width: 320, height: 900 },
      colorScheme: ["ko", "ja", "zh-CN"].includes(locale) ? "dark" : "light",
      reducedMotion: "reduce",
      serviceWorkers: "block",
    });
    page.setDefaultTimeout(25000);
    const unexpected: string[] = [];
    page.on("pageerror", (e) => unexpected.push(e.message));
    page.on("websocket", () => unexpected.push("socket"));
    const sensitive = /SensitiveRun|PrivateTag|PrivateLocation|HiddenDesk|session991|local-response|parcel/;
    await page.addInitScript(
      ({ origin, locale }) => {
        if (location.origin === origin) localStorage.setItem("agent-ui-locale", locale);
      },
      { origin: new URL(base).origin, locale },
    );
    await page.route("**/*", (route) => {
      const req = route.request(),
        url = new URL(req.url());
      if (url.origin === new URL(base).origin && req.method() === "GET" && !sensitive.test(req.url())) {
        if (url.pathname.startsWith("/api/"))
          return route.fulfill({
            json: { targets: [], sessions: [], promptSets: [], regressions: [], variants: {}, destinations: {} },
          });
        return route.continue();
      }
      unexpected.push(req.method());
      return route.abort();
    });
    await page.goto(base + "/benchmarks/upgrade");
    await page.waitForFunction((tag) => document.documentElement.lang === tag, locale);
    await page.waitForLoadState("networkidle");
    const pane = page.locator("[data-extraction]");
    const get = (name: string) => pane.locator("[data-portable-" + name + "]");
    const press = (name: string) => get(name).press("Enter");
    const focus = (node: Locator) => node.and(page.locator(":focus")).waitFor({ state: "attached" });
    await pane.locator(":scope > summary").press("Enter");
    await get("sheet").locator(":scope > summary").press("Enter");
    await pane
      .locator("[data-sheet=file]")
      .setInputFiles([file("tasks.jsonl", portableTasks(plan)), file("key.json", portableKey(plan))]);
    await pane.locator("[data-sheet=begin]").press("Enter");
    await focus(get("review"));

    await press("open=A");
    const input = get("input");
    await input.fill(events);
    await press("parse");
    await focus(get("preview"));
    const issue = pane.locator('[data-event-issue="difference"]');
    labels.add(await issue.innerText());
    assert.match(await issue.innerText(), /#2/);
    assert.doesNotMatch(await get("preview").innerText(), sensitive);
    await checkAnalysisPanel(get("preview"), "portable-events-" + locale);
    await issue.locator("[data-event-locate]").press("Enter");
    await focus(input);
    assert.equal(
      await input.evaluate((n: HTMLTextAreaElement) => n.value.slice(n.selectionStart, n.selectionEnd)),
      events.split("\n")[4],
    );
    await input.fill(
      JSON.stringify(response(message("{}"), { ...message(valid.slice(0, 9), valid.slice(9)), id: "m2" })),
    );
    await press("parse");
    await focus(get("preview"));
    assert.ok(await get("accept").isDisabled());
    await get('choice="1"').selectOption("1");
    await get('raw="1"').locator("summary").press("Enter");
    await pane.locator('[data-event-parts="2"]').waitFor();
    await press("accept");
    await focus(get("results"));
    assert.equal(await get("tally=A-personal").innerText(), "1 / 1");
    assert.deepEqual(unexpected, []);
    await page.close();
  }
  assert.equal(labels.size, 5);
});
