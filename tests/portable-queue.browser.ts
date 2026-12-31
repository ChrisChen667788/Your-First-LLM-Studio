import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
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

test("9.96 · reject a foreign file, compare import sources, undo a mixed revision, and export only the missing side", async (t) => {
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
      "queue-fixture",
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
    const privateData = /ParcelRound|HiddenDesk|queue-fixture|receipt-B|private-run|wrong-batch/;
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
    const field = (name: string) => review.locator("[data-queue-" + name + "]");
    const indexed = (name: string, n: number) => field(name + '="' + n + '"');
    const tally = (side: "A" | "B") => review.locator("[data-portable-tally=" + side + "-personal]").innerText();
    async function preview(side: "A" | "B", ...data: string[]) {
      await field("open=" + side).press("Enter");
      await field("files").setInputFiles(data.map((text, i) => localFile("private-run-" + i + ".jsonl", text)));
      await indexed("preview", data.length).waitFor();
      const panel = indexed("preview", 1).locator("..");
      await focus(panel);
      assert.doesNotMatch(await field("input=" + side).innerText(), privateData);
    }
    async function accept(n: number) {
      await indexed("accept", n).press("Enter");
      await indexed("preview", n).waitFor({ state: "detached" });
      await field("choose").waitFor();
    }
    async function leave() {
      await review.locator("[data-portable-cancel]").press("Enter");
      await field("files").waitFor({ state: "detached" });
      await history.waitFor();
    }
    async function budget(a: number, b: number) {
      const message = await history.locator("[data-history-budget]").innerText();
      assert.ok(message.startsWith("A × " + a + " + B × " + b + " = " + (a + b) + " "), locale + " " + message);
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
    const mixed = answer("A", 1, "fail") + "\n" + answer("A", 3, "fail").replace(plan.batch, "wrong-batch");
    await preview("A", answer("A", 3), mixed, answer("A", 1));
    const rejected = indexed("preview", 2);
    await rejected.getByRole("alert").waitFor();
    assert.match(await rejected.innerText(), /L2/);
    assert.equal(await indexed("accept", 2).count(), 0);
    await checkAnalysisPanel(field("input=A"), "portable-queue-" + locale);
    await accept(3);
    await accept(1);
    await rejected.waitFor();
    await leave();
    assert.equal(await tally("A"), "2 / 2");
    await budget(0, 2);

    const split = field("split");
    await split.locator("summary").press("Enter");
    await field("cap").selectOption("1");
    assert.equal(await field("slice").count(), 2);
    const save = indexed("save", 2);
    assert.ok(await save.isDisabled());
    await field("allow").press("Space");
    const [download] = await Promise.all([page.waitForEvent("download"), save.press("Enter")]);
    const raw = await readFile(await download.path(), "utf8");
    assert.deepEqual(JSON.parse(raw), { custom_id: plan.tasks[1].id, prompt: plan.tasks[1].prompt });
    assert.match(await indexed("slice", 2).innerText(), new RegExp("B .*#3 .*" + Buffer.byteLength(raw) + " B"));
    assert.ok(await save.isDisabled());

    await preview("B", answer("B", 1));
    await accept(1);
    await leave();
    assert.equal(await tally("B"), "1 / 1");
    await budget(0, 1);
    const covered = history.locator("[data-history-covered]");
    assert.equal(await covered.innerText(), "1/2");

    // One new file conflicts with B #1 and fills B #3. Undoing only
    // the conflicting row would leave the wrong budget for #3.
    await preview("B", answer("B", 3, "fail") + "\n" + answer("B", 1, "fail"));
    await accept(1);
    await leave();
    await budget(0, 0);
    assert.equal(await tally("B"), "0 / 1");
    await history.locator("[data-history-task]").selectOption("1");
    await history.locator("[data-history-reason=conflict]").waitFor();
    assert.equal(await history.locator("[data-history-entry=B]").count(), 2);
    const sources = await history.locator("[data-history-entry=B] [data-history-source]").allInnerTexts();
    assert.match(sources[0], /3\D+1$/);
    assert.match(sources[1], /4\D+2$/);
    assert.doesNotMatch(await history.innerText(), /private-run|wrong-batch/);
    await checkAnalysisPanel(history, "portable-undo-" + locale);
    await field("undo").press("Enter");
    await budget(0, 1);
    assert.equal(await tally("B"), "1 / 1");
    assert.equal(await tally("A"), "2 / 2");
    assert.equal(await covered.innerText(), "1/2");
    await history.locator("[data-history-task]").selectOption("1");
    assert.equal(await history.locator("[data-history-entry=B]").count(), 1);
    await history.locator("[data-history-reason=comparable]").waitFor();
    const state = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage, location.href]));
    assert.doesNotMatch(state, privateData);
    assert.deepEqual(unexpected, []);
    await page.close();
  }
});
