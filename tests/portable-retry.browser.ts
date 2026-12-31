import assert from "node:assert/strict";
import test from "node:test";
import { chromium, webkit, type Locator } from "playwright";
import { createPortablePlan, portableKey, portableTasks } from "@/features/benchmark/portable-sheet";
import { APP_LOCALES } from "@/lib/i18n";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

const base = process.env.BENCHMARK_BROWSER_BASE_URL ?? "http://127.0.0.1:3011";
const isWebKit = process.env.CONTINUITY_WEBKIT === "1";
const localFile = (name: string, text: string) => ({
  name,
  mimeType: "application/json",
  buffer: Buffer.from(text),
});

test("9.86–87 · retry one missing side, isolate duplicates and undo a keyboard return to the draft", async (t) => {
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
      "retry-fixture",
    );
    function answer(side: "A" | "B", line: 1 | 3, kind: "pass" | "cut" | "fail" = "pass") {
      return JSON.stringify({
        custom_id: plan.batch + "-" + line,
        id: "receipt-" + side + "-" + line + "-" + kind,
        model: "fixture-" + side,
        status: "complete",
        output: { code: kind === "fail" ? "008" : "007" },
        truncated: kind === "cut",
        studio: {
          round: 1,
          template: "frozen",
          mode: "prompt",
          cache: "miss",
          runId: "run-" + side + "-" + kind,
          at: kind === "fail" ? "2026-12-29T08:08:00Z" : "2026-12-29T08:00:00Z",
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
    const privateData = /ParcelRound|HiddenDesk|retry-fixture|receipt-B|DraftOnly/;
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
    const editor = (key: string) => pane.locator('[data-extract="' + key + '"]');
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
    async function budget(a: number, b: number) {
      const message = await history.locator("[data-history-budget]").innerText();
      assert.ok(message.startsWith("A × " + a + " + B × " + b + " = " + (a + b) + " "), locale + " " + message);
    }
    await pane.locator(":scope > summary").press("Enter");
    await editor("scenario").fill("DraftOnly");
    await editor("prompt").fill("DraftOnly unfinished");
    await editor("source").fill("DraftOnly source");
    await editor("key-0").fill("reference");
    await editor("value-0").fill("010");
    await sheet.locator(":scope > summary").press("Enter");
    await control("file").setInputFiles([
      localFile("tasks.jsonl", portableTasks(plan)),
      localFile("key.json", portableKey(plan)),
    ]);
    await focus(control("preview"));
    await control("begin").press("Enter");
    await focus(review);
    await take("A", answer("A", 3), answer("A", 1));
    await budget(0, 2);
    await take("B", answer("B", 1), answer("B", 3, "cut"));
    await budget(0, 1);
    await take("B", answer("B", 1));
    await budget(0, 1);
    assert.equal(await history.locator("[data-history-covered]").innerText(), "1/2");
    assert.equal(await history.locator("[data-history-duplicates]").innerText(), "1");
    assert.equal(await history.locator("[data-history-repeated]").innerText(), "0");
    const task = history.locator("[data-history-task]");
    const mode = history.locator("[data-history-mode]");
    const reason = history.locator("[data-history-reason]");
    assert.equal(await task.inputValue(), "3");
    assert.equal(await reason.getAttribute("data-history-reason"), "missing");
    // macOS reserves Home/End for scrolling. Type the visible task
    // number in the focused native control on Chromium instead.
    await task.focus();
    if (isWebKit) await task.selectOption("1");
    else await page.keyboard.type("#1");
    assert.equal(await task.inputValue(), "1");
    assert.equal(await reason.getAttribute("data-history-reason"), "comparable");
    assert.equal(await history.locator('[data-history-entry="B"]').count(), 2);
    await task.selectOption("3");
    await task.focus();
    assert.equal(await task.inputValue(), "3");
    await page.keyboard.press("Tab");
    await focus(history.locator("[data-history-round]"));
    await mode.selectOption("A");
    await budget(0, 0);
    await mode.selectOption("B");
    await budget(0, 1);
    await mode.selectOption("both");
    await budget(1, 1);
    await mode.selectOption("all");
    await budget(2, 2);
    // Repairing an interruption closes the missing-side budget. A graded
    // failure still belongs on the return list, exactly once.
    await take("B", answer("B", 3, "fail"));
    await budget(0, 0);
    assert.equal(await history.locator("[data-history-covered]").innerText(), "2/2");
    const attempts = history.locator('[data-history-entry="B"]');
    assert.equal(await attempts.count(), 2);
    for (const [i, kind] of ["cut", "fail"].entries()) {
      const entry = attempts.nth(i);
      await entry.locator("summary").press("Enter");
      const detail = await entry.innerText();
      assert.ok(detail.includes("receipt-B-3-" + kind));
      assert.ok(detail.includes(i === 0 ? "08:00:00Z" : "08:08:00Z"));
    }
    await checkAnalysisPanel(history, "portable-retry-" + locale);
    const bringBack = history.locator("[data-history-return]");
    // Safari's default keyboard navigation skips buttons. Option-Tab
    // temporarily includes them without changing the user's preferences.
    const tabToButton = isWebKit && process.platform === "darwin" ? "Alt+Tab" : "Tab";
    await mode.focus();
    await page.keyboard.press(tabToButton);
    await focus(bringBack);
    await page.keyboard.press("Enter");
    const carry = review.locator("[data-portable-return]");
    await focus(carry);
    assert.equal(await carry.locator("p").first().innerText(), "#3");
    const replace = carry.locator("[data-portable-replace]");
    assert.ok(await replace.isDisabled());
    await carry.locator("[data-portable-replace-consent]").press("Space");
    await page.keyboard.press(tabToButton);
    await focus(replace);
    await page.keyboard.press("Enter");
    await focus(editor("scenario"));
    assert.equal(await review.count(), 0);
    assert.equal(await editor("scenario").inputValue(), "ParcelRound");
    const restored = pane.locator("[data-extraction-row]");
    assert.equal(await restored.count(), 1);
    assert.match(await restored.innerText(), /HiddenDesk3/);
    await editor("revert").press("Enter");
    await focus(editor("prompt"));
    assert.equal(await restored.count(), 0);
    assert.equal(await editor("revert").count(), 0);
    assert.equal(await editor("scenario").inputValue(), "DraftOnly");
    assert.equal(await editor("prompt").inputValue(), "DraftOnly unfinished");
    assert.equal(await editor("source").inputValue(), "DraftOnly source");
    assert.equal(await editor("key-0").inputValue(), "reference");
    assert.equal(await editor("value-0").inputValue(), "010");
    const stored = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage, location.href]));
    assert.doesNotMatch(stored, privateData);
    assert.deepEqual(unexpected, []);
    await page.close();
  }
});
