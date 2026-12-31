import assert from "node:assert/strict";
import test from "node:test";
import { chromium, webkit, type Locator } from "playwright";
import { APP_LOCALES } from "@/lib/i18n";
import { createPortablePlan, portableKey, portableTasks } from "@/features/benchmark/portable-sheet";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

const base = process.env.BENCHMARK_BROWSER_BASE_URL ?? "http://127.0.0.1:3011";
const isWebKit = process.env.CONTINUITY_WEBKIT === "1";
const localFile = (name: string, text: string) => ({
  name,
  mimeType: "application/json",
  buffer: Buffer.from(text),
});

test("9.94–95 · inspect cross-turn evidence and bounded time estimates in five locales", async (t) => {
  const browser = await (isWebKit ? webkit : chromium).launch();
  t.after(() => browser.close());
  for (const locale of APP_LOCALES) {
    // Deliberately skip #2. A subset keeps its original task numbers.
    const plan = createPortablePlan(
      {
        scenario: "ParcelRound",
        tasks: [1, 2, 3].map((i) => ({
          source: "HiddenDesk" + i,
          prompt: "Find the parcel code for branch " + i,
          critical: i === 3,
          exact: true,
          fields: [{ key: "code", type: "string", value: "007" }],
        })),
        draft: null,
        at: null,
      },
      [1, 3],
      locale,
      "context-fixture",
    );
    function answer(side: "A" | "B", line: 1 | 3, round: number, previousResponseId?: string) {
      return JSON.stringify({
        custom_id: plan.batch + "-" + line,
        model: "fixture-" + side,
        id: "receipt-" + side + "-" + line + "-" + round,
        status: "complete",
        output: { code: side === "B" && line === 1 && round === 1 ? "010" : "007" },
        usage: {
          input_tokens: 47,
          input_tokens_details: { cached_tokens: 12 },
          output_tokens: 24,
          output_tokens_details: { reasoning_tokens: 5 },
        },
        studio: {
          round,
          previousResponseId,
          mode: "prompt",
          template: "plain",
          cache: "miss",
          runId: side + "-run-" + round,
          clock: "request",
          load: "serial",
          elapsedMs: round * 100,
        },
      });
    }
    const page = await browser.newPage({
      locale,
      viewport: { width: 320, height: 940 },
      colorScheme: locale === "en" ? "dark" : "light",
      reducedMotion: "reduce",
      serviceWorkers: "block",
    });
    page.setDefaultTimeout(20000);
    const unexpected: string[] = [];
    page.on("pageerror", (e) => unexpected.push(e.message));
    page.on("websocket", () => unexpected.push("socket"));
    const privateData = /ParcelRound|HiddenDesk|context-fixture|receipt-B|DraftOnly/;
    await page.addInitScript(
      ({ origin, tag }) => {
        if (location.origin === origin) localStorage.setItem("agent-ui-locale", tag);
      },
      { origin: new URL(base).origin, tag: locale },
    );
    await page.route("**/*", (route) => {
      const request = route.request(),
        url = new URL(request.url());
      if (url.origin !== new URL(base).origin || request.method() !== "GET" || privateData.test(request.url())) {
        unexpected.push(request.method());
        return route.abort();
      }
      if (url.pathname.startsWith("/api/"))
        return route.fulfill({
          json: { targets: [], sessions: [], promptSets: [], regressions: [], variants: {}, destinations: {} },
        });
      return route.continue();
    });
    await page.goto(base + "/benchmarks/upgrade");
    await page.waitForFunction((tag) => document.documentElement.lang === tag, locale);
    await page.waitForLoadState("networkidle");
    const pane = page.locator("[data-extraction]");
    const sheet = pane.locator("[data-portable-sheet]");
    const control = (key: string) => sheet.locator('[data-sheet="' + key + '"]');
    const review = pane.locator("[data-portable-review]");
    const history = review.locator("[data-portable-history]");
    const focus = (node: Locator) => node.and(page.locator(":focus")).waitFor({ state: "attached" });
    async function take(side: "A" | "B", ...records: string[]) {
      await review.locator('[data-portable-open="' + side + '"]').press("Enter");
      const input = review.locator('[data-portable-responses="' + side + '"]');
      await input.locator("[data-portable-input]").fill(records.join("\n"));
      await input.locator("[data-portable-parse]").press("Enter");
      await focus(input.locator("[data-portable-preview]"));
      const accept = input.locator("[data-portable-accept]");
      assert.ok(await accept.isEnabled());
      await accept.press("Enter");
      await focus(review.locator("[data-portable-results]"));
    }
    await pane.locator(":scope > summary").press("Enter");
    await sheet.locator(":scope > summary").press("Enter");
    await control("file").setInputFiles([
      localFile("tasks.jsonl", portableTasks(plan)),
      localFile("key.json", portableKey(plan)),
    ]);
    await focus(control("preview"));
    await control("begin").press("Enter");
    await focus(review);
    for (const side of ["A", "B"] as const) {
      await take(side, answer(side, 1, 1), answer(side, 1, 2), answer(side, 3, 1, "receipt-" + side + "-1-1"));
    }
    await history.locator("[data-history-task]").selectOption("3");
    const info = history.locator("[data-context-status]");
    assert.equal(await info.getAttribute("data-context-status"), "different");
    assert.match(await info.innerText(), /#2/);
    assert.match(await history.locator("[data-context-cost]").innerText(), /A × 2 . B × 2/);
    assert.equal(await history.locator("[data-history-reason]").getAttribute("data-history-reason"), "history");
    const before = await history.locator("[data-history-entry=A]").innerText();
    assert.doesNotMatch(before, /receipt-A/);
    const parent = history.locator("[data-history-entry=A] summary");
    await parent.press("Enter");
    assert.match(await history.locator("[data-history-entry=A]").innerText(), /receipt-A-1-1/);
    await parent.press("Enter");
    await history.locator("[data-history-mode]").selectOption("both");
    const saved = history.locator("[data-context-saved]");
    assert.equal(await saved.getAttribute("data-context-saved"), "2");
    assert.match(await saved.innerText(), /200–400 ms/);
    await checkAnalysisPanel(history, "portable-context-" + locale);
    await history.locator("[data-history-task]").selectOption("1");
    assert.match(await history.locator("[data-context-range=A]").innerText(), /100–200 ms/);
    assert.match(await history.locator("[data-context-side=A]").innerText(), /47 \/ 12/);
    assert.match(await history.locator("[data-context-side=A]").innerText(), /24 \/ 5/);
    assert.deepEqual(unexpected, []);
    await page.close();
  }
});
