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

test("9.102–105 · private snapshot mapping, unknowns, veto and raw answer links in five locales", async (t) => {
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
          critical: true,
          exact: true,
          fields: [{ key: "code", type: "string", value: "007" }],
        })),
        draft: null,
        at: null,
      },
      [3],
      locale,
      "identity-fixture",
    );
    const requested = "PrivateAlias" + "x".repeat(212);
    const from = "2026-10-01T11:20:00Z",
      at = "2026-10-01T11:20:30Z",
      to = "2026-10-01T11:21:00Z";
    const digest = "a".repeat(64);
    const privateRecords = {
      requests: ["A", "B"].map((side) => ({
        runId: "run-" + side,
        responseId: "receipt-" + side,
        requested,
        started: from,
        finished: to,
        servedDigest: digest,
        adapter: "none",
        settings: "base",
      })),
      instances: ["private-instance-1", "private-instance-2"].map((id) => ({
        id,
        model: "local-v1",
        before: "v1",
        after: "v1",
        catalogDigest: digest,
        from,
        to,
      })),
      aliases: [{ from: requested, to: "local-v1" }],
    };
    const answer = (side: string) =>
      JSON.stringify({
        custom_id: plan.tasks[0].id,
        model: "local-v1",
        status: "complete",
        id: "receipt-" + side,
        output: side === "A" ? '```json\n{"code":"007"}\n```' : '{"code":"008"}',
        studio: {
          round: 1,
          cache: "miss",
          template: "plain",
          history: [],
          mode: side === "A" ? "prompt" : "schema",
          runId: "run-" + side,
          at,
        },
      });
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
    const privateData = /ParcelRound|HiddenDesk|identity-fixture|receipt-B|DraftOnly|PrivateAlias|private-instance/;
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
    await take("A", answer("A"));
    const panel = review.locator("[data-identity]");
    const item = (name: string) => panel.locator("[data-identity-" + name + "]");
    await panel.locator(":scope > summary").press("Enter");
    await item("needed=B").waitFor();
    assert.equal(await item("effect").getAttribute("data-identity-effect"), "missing");
    assert.equal(await item("reported").innerText(), "local-v1");
    assert.notEqual(await item("request").innerText(), "local-v1");
    await take("B", answer("B"));
    if (!(await panel.evaluate((node) => (node as HTMLDetailsElement).open)))
      await panel.locator(":scope > summary").press("Enter");
    await item("effect=identity").waitFor();
    await item("input").locator("summary").press("Enter");
    await item("blank").press("Enter");
    await focus(item("json"));
    assert.equal(JSON.parse(await item("json").inputValue()).requests.length, 2);
    await item("json").fill("{");
    await item("apply").press("Enter");
    await focus(item("json"));
    await item("error=json").waitFor();
    await item("json").fill(JSON.stringify(privateRecords));
    await item("apply").press("Enter");
    await focus(item("row"));
    assert.equal(await item("json").inputValue(), "");
    assert.equal(await item("snapshot").inputValue(), "");
    await item("snapshot").selectOption("private-instance-1");
    await item("status=mismatch").waitFor();
    await item("alias").press("Enter");
    await item("status=aligned").waitFor();
    await item("row").selectOption("1");
    assert.equal(await item("snapshot").inputValue(), "");
    await item("snapshot").selectOption("private-instance-2");
    assert.equal(await item("request").innerText(), requested);
    await item("effect=same").waitFor();
    await item("business=exposed").waitFor();
    await item("constraint").locator("summary").press("Enter");
    await item("kind=fence").press("Space");
    await item("veto='1'").waitFor();
    await item("business=new").waitFor();
    await item("effect=loss").waitFor();
    await item("evidence").locator("summary").press("Enter");
    await checkAnalysisPanel(panel, "portable-identity-" + locale);
    await item("alias").press("Enter");
    await item("status=mismatch").waitFor();
    await item("effect=identity").waitFor();
    await item("jump=A").press("Enter");
    const picker = review.locator("[data-portable-score-picker]");
    await focus(picker);
    assert.equal(await picker.inputValue(), "0");
    assert.equal(await review.locator("[data-portable-tally=A-personal]").innerText(), "0 / 1");
    await item("jump=B").press("Enter");
    await focus(picker);
    assert.equal(await picker.inputValue(), "1");
    await item("clear").press("Enter");
    await focus(review);
    assert.equal(await item("alias").count(), 0);
    assert.doesNotMatch((await panel.textContent()) ?? "", /PrivateAlias|private-instance/);
    assert.doesNotMatch(
      await page.evaluate(() => JSON.stringify([localStorage, sessionStorage, location.href])),
      privateData,
    );
    assert.deepEqual(unexpected, []);
    await page.close();
  }
});
