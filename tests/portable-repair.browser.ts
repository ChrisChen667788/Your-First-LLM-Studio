import test from "node:test";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { APP_LOCALES } from "@/lib/i18n";
import { createPortablePlan, portableTasks, portableKey } from "@/features/benchmark/portable-sheet";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

const base = process.env.BENCHMARK_BROWSER_BASE_URL ?? "http://127.0.0.1:3011";
const file = (name: string, text: string) => ({ name, mimeType: "application/json", buffer: Buffer.from(text) });
const key = "quantity" + "x".repeat(48) + "/~末";
const plan = createPortablePlan(
  {
    scenario: "HiddenDesk",
    at: null,
    draft: null,
    tasks: [
      {
        source: "HiddenDesk",
        prompt: "Read the receipt and report the quantity",
        critical: true,
        exact: true,
        fields: [
          { key, type: "number", value: "11" },
          { key: "code", type: "string", value: "007" },
        ],
      },
    ],
  },
  [1],
  "en",
  "receipt990",
);
const wrap = (output: string) => JSON.stringify({ status: "complete", custom_id: plan.tasks[0].id, output });
const a = wrap("```json\n" + JSON.stringify({ code: "007", [key]: 11, more: false }) + "\n```");
const b = wrap('{"code":"007"}');

test("01–10 · try fixes locally and locate the missing field on the other side without changing selection or totals", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const labels = new Set<string>();
  for (const locale of APP_LOCALES) {
    const page = await browser.newPage({
      viewport: { width: 320, height: 920 },
      locale,
      colorScheme: ["ko", "ja"].includes(locale) ? "dark" : "light",
      reducedMotion: "reduce",
      serviceWorkers: "block",
    });
    const unexpected: string[] = [];
    page.setDefaultTimeout(25000);
    page.on("pageerror", (e) => unexpected.push(e.message));
    page.on("websocket", () => unexpected.push("socket"));
    await page.addInitScript(
      ({ origin, locale }) => {
        if (location.origin === origin) localStorage.setItem("agent-ui-locale", locale);
      },
      { origin: new URL(base).origin, locale },
    );
    await page.route("**/*", (route) => {
      const req = route.request(),
        url = new URL(req.url());
      if (
        url.origin === new URL(base).origin &&
        req.method() === "GET" &&
        !/receipt990|HiddenDesk|quantityxxxx/.test(req.url())
      ) {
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
    await page.waitForFunction((s) => document.documentElement.lang === s, locale);
    await page.waitForLoadState("networkidle");
    const pane = page.locator("[data-extraction]");
    const get = (s: string) => pane.locator("[data-portable-" + s + "]");
    const fix = (s: string) => pane.locator("[data-repair-" + s + "]");
    const button = (s: string) => fix(s).press("Enter");
    await pane.locator(":scope > summary").press("Enter");
    await get("sheet").locator(":scope > summary").press("Enter");
    await pane
      .locator("[data-sheet=file]")
      .setInputFiles([file("key.json", portableKey(plan)), file("tasks.jsonl", portableTasks(plan))]);
    await pane.locator("[data-sheet=begin]").press("Enter");
    for (const [side, payload] of [
      ["B", b],
      ["A", a],
    ]) {
      await get("open=" + side).press("Enter");
      await get("input").fill(payload);
      await get("parse").press("Enter");
      await get("accept").press("Enter");
    }
    assert.equal(await get("tally=A-personal").innerText(), "0 / 1");
    const scorePicker = await get("score-picker").inputValue();
    const requestCount = pane.locator("[data-history-budget]");
    const previous = await requestCount.innerText();
    assert.equal(await fix("panel").count(), 0);
    assert.doesNotMatch(await get("scores").innerText(), /quantityxxxx/);
    labels.add(await fix("open").innerText());
    await button("open");
    for (const kind of ["fence", "order", "extras"]) await fix("kind=" + kind).press("Space");
    await fix("result=repaired").waitFor();
    await fix("after=pass").waitFor();
    await fix("strict=pass").waitFor();
    assert.deepEqual(JSON.parse(await fix("preview").innerText()), { [key]: 11, code: "007" });
    await fix("field").selectOption("/code");
    await button("side=B");
    await button("jump");
    await fix("location").and(page.locator(":focus")).waitFor({ state: "attached" });
    const field = await fix("field").inputValue();
    assert.equal(field, "/" + key.replace("/~", "~1~0"));
    await fix("issue=missing").waitFor();
    await fix("impact").locator("summary").press("Enter");
    await checkAnalysisPanel(fix("panel"), "portable-repair-" + locale);
    await button("side=A");
    assert.equal(await fix("field").inputValue(), field);
    await fix("issue=match").waitFor();
    await get("share").press("Enter");
    const summary = JSON.parse(await get("scores").locator("pre:visible").last().innerText());
    assert.equal(summary.A.personal.passed, 0);
    assert.doesNotMatch(JSON.stringify(summary), /quantityxxxx|receipt990|more|HiddenDesk|007/);
    await button("reset");
    await fix("panel").and(page.locator(":focus")).waitFor({ state: "attached" });
    await fix("after=fail").waitFor();
    assert.equal(await fix("preview").innerText(), JSON.parse(a).output);
    assert.equal(await get("score-picker").inputValue(), scorePicker);
    assert.equal(await requestCount.innerText(), previous);
    await button("open");
    assert.equal(await fix("panel").count(), 0);
    assert.deepEqual(unexpected, []);
    await page.close();
  }
  assert.equal(labels.size, 5);
});
