import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { chromium, webkit, type Locator } from "playwright";
import { createPortablePlan, portableKey, portableTasks } from "@/features/benchmark/portable-sheet";
import { freezeScope, makeBudget } from "@/features/benchmark/portable-scope";
import { timingFormat } from "@/features/benchmark/portable-timing";
import { APP_LOCALES } from "@/lib/i18n";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

const base = process.env.BENCHMARK_BROWSER_BASE_URL ?? "http://127.0.0.1:3011";
const file = (text: string, index: number) => ({
  name: "PrivateFilename" + index + ".json",
  mimeType: "application/json",
  buffer: Buffer.from(text),
});
const row = (side: "A" | "B", line: number, start: number) => ({
  side,
  line,
  load: [start, start + 50],
  queue: [start + 30, start + 100],
  generate: [start + 100, start + 5900],
  save: [start + 5800, start + 6000],
});
const host = "PrivateHost";
const full = {
  kind: "full",
  clock: "PrivateTimerA",
  host,
  rows: [row("A", 1, 0), row("A", 3, 5000), row("B", 1, 12000), row("B", 3, 20000)],
};
const selected = { kind: "selected", clock: "PrivateTimerB", host, rows: [row("A", 3, 0), row("B", 3, 0)] };
const privateData = /Private(?:Filename|Host|Timer|Model|Desk|Fixture)|ProtectedBatch|SensitiveLocation|FrozenKey/;
test("31–35, 41–42 · five-locale interval and material review stays on device, changing scope clears it", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const localized = new Set<string>();
  for (const locale of APP_LOCALES) {
    const plan = createPortablePlan(
      {
        scenario: "PrivateFixture",
        tasks: [1, 2, 3].map((i) => ({
          source: "PrivateDesk",
          prompt: "Find the parcel code in document " + i,
          critical: i === 3,
          exact: true,
          fields: [{ key: "code", type: "string", value: "FrozenKey" }],
        })),
        draft: null,
        at: null,
      },
      [1, 3],
      locale,
      "ProtectedBatch",
    );
    const key = portableKey(plan);
    const budget = makeBudget(plan, [3], "both");
    const scope = JSON.stringify(await freezeScope(plan, [], budget, 4, []));
    const env = JSON.stringify({
      format: "studio.environment.v1",
      batch: plan.batch,
      host,
      system: "macOS",
      chip: "demo",
      memoryGiB: 32,
      runtime: "local",
      version: "1.2",
      models: { A: "PrivateModel" + "x".repeat(180), B: "PrivateModelB" },
    });
    const timing = JSON.stringify({ format: timingFormat, batch: plan.batch, runs: [full, selected] });
    const page = await browser.newPage({
      locale,
      viewport: { width: 320, height: 910 },
      reducedMotion: "reduce",
      colorScheme: ["zh-CN", "ko", "ja"].includes(locale) ? "dark" : "light",
      serviceWorkers: "block",
    });
    page.setDefaultTimeout(25000);
    const unexpected: string[] = [];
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
      if (url.origin !== new URL(base).origin || req.method() !== "GET" || privateData.test(req.url())) {
        unexpected.push(req.method());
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
    const pane = page.locator("[data-extraction]"),
      sheet = pane.locator("[data-portable-sheet]"),
      review = pane.locator("[data-portable-review]");
    const area = review.locator("[data-scope]"),
      timings = area.locator("[data-timing]");
    const field = (s: string) => timings.locator("[data-timing-" + s + "]");
    const focus = (l: Locator) => l.and(page.locator(":focus")).waitFor({ state: "attached" });
    const open = (node: Locator) => node.locator(":scope > summary").press("Enter");
    async function upload(...files: string[]) {
      await field("files").setInputFiles(files.map(file));
      await focus(field("result"));
      assert.doesNotMatch(await timings.innerText(), privateData);
      assert.equal(await field("files").inputValue(), "");
    }
    await open(pane);
    await open(sheet);
    await sheet.locator("[data-sheet=file]").setInputFiles([file(key, 0), file(portableTasks(plan), 1)]);
    await focus(sheet.locator("[data-sheet=preview]"));
    await sheet.locator("[data-sheet=begin]").press("Enter");
    await focus(review);
    await open(area);
    const first = area.locator('[data-scope-pick="1"]');
    assert.ok(await first.isChecked());
    await first.press("Space");
    await open(timings);
    localized.add(await timings.locator(":scope > summary").innerText());
    await upload(timing);
    await field("check=review").waitFor();
    assert.equal(await field("run=full").locator("[data-timing-active]").innerText(), "23000 ms");
    assert.equal(await field("run=selected").locator("[data-timing-active]").innerText(), "6000 ms");
    assert.match(await field("difference").innerText(), /17000 ms/);
    await field("target").selectOption("5");
    const earlier = await field("tip=A").innerText();
    await field("target").selectOption("30");
    assert.notEqual(await field("tip=A").innerText(), earlier);
    await upload(key, scope, env, timing);
    await field("check=ok").waitFor();
    await field("risk=answers").first().waitFor();
    await field("risk=identity").first().waitFor();
    await checkAnalysisPanel(timings, "portable-timing-" + locale);
    await field("clear").press("Enter");
    await focus(field("choose"));
    assert.equal(await field("result").count(), 0);
    await upload(env.replace("PrivateModelB", "/Users/SensitiveLocation/home"), timing.replace("[0,50]", "[10,5]"));
    await field("risk=path").first().waitFor();
    await field("issue=bounds").waitFor();
    assert.equal(await field("cost").count(), 0);
    await open(field("templates"));
    const [download] = await Promise.all([page.waitForEvent("download"), field("template=timing").press("Enter")]);
    const template = await readFile(await download.path(), "utf8");
    assert.doesNotMatch(template, /PrivateModel|PrivateHost|SensitiveLocation|FrozenKey/);
    assert.equal(JSON.parse(template).runs[1].rows.length, 2);
    await first.press("Space");
    await field("result").waitFor({ state: "detached" });
    await upload(key, scope, env);
    await field("issue=range").waitFor();
    await field("check=review").waitFor();
    const stored = await page.evaluate(() => JSON.stringify([location.href, localStorage, sessionStorage]));
    assert.doesNotMatch(stored, privateData);
    assert.deepEqual(unexpected, []);
    await page.close();
  }
  assert.equal(localized.size, APP_LOCALES.length);
});
