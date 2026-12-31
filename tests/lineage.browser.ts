import { readFile } from "node:fs/promises";
import test from "node:test";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { APP_LOCALES } from "@/lib/i18n";
import { exampleExecution } from "./fixtures/lineage-sample";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

const base = process.env.BENCHMARK_BROWSER_BASE_URL ?? "http://127.0.0.1:3011";
test("9.219 · review dispatches, commits and repeat proposals locally", async (t) => {
  assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/);
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const titles = new Set<string>();
  for (const locale of APP_LOCALES)
    await t.test(locale, { timeout: 125000 }, async (journey) => {
      const page = await browser.newPage({
        locale,
        viewport: { width: 320, height: 920 },
        colorScheme: ["ko", "ja"].includes(locale) ? "dark" : "light",
        reducedMotion: "reduce",
        serviceWorkers: "block",
      });
      journey.after(() => page.close());
      page.setDefaultTimeout(15000);
      const errors: string[] = [];
      let armed = false;
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("websocket", () => errors.push("socket"));
      await page.addInitScript((l) => localStorage.setItem("agent-ui-locale", l), locale);
      await page.route("**/*", async (route) => {
        const req = route.request(),
          url = new URL(req.url());
        if (armed || url.origin !== base || req.method() !== "GET") {
          errors.push(req.method() + " " + url.pathname);
          return route.abort();
        }
        return url.pathname.startsWith("/api/")
          ? route.fulfill({
              json: { targets: [], sessions: [], promptSets: [], regressions: [], variants: {}, destinations: {} },
            })
          : route.continue();
      });
      const loc = (k: string) => page.locator("[data-" + k + "]"),
        key = (k: string) => loc(k).filter({ visible: true }).press("Enter"),
        open = (k: string) => loc(k).locator(":scope > summary").press("Enter"),
        focus = (k: string) => page.locator("[data-" + k + "]:focus").waitFor(),
        panel = (k: string) => checkAnalysisPanel(loc(k), locale + "-" + k);

      async function pick(k: string, ...data: string[]) {
        const [chooser] = await Promise.all([page.waitForEvent("filechooser"), key(k)]);
        await chooser.setFiles(
          data.map((raw) => ({ name: "same.json", mimeType: "application/json", buffer: Buffer.from(raw) })),
        );
      }
      async function download(k: string) {
        const [d] = await Promise.all([page.waitForEvent("download"), key(k)]);
        return readFile(await d.path(), "utf8");
      }
      await page.goto(base + "/benchmarks/upgrade", { waitUntil: "networkidle" });
      await page.locator("#response-check>summary").press("Enter");
      await open("recheck");
      await loc("review-open=A").waitFor();
      await page.waitForLoadState("networkidle");
      armed = true;

      const a = exampleExecution(),
        b = exampleExecution("B"),
        duplicate = exampleExecution("A", 1, 2);
      const json = JSON.stringify;
      await pick("review-open=A", a.raw);
      await open("lineage");
      titles.add(await loc("lineage").locator(":scope > summary").innerText());
      await loc("lin-gap=host").waitFor();
      await key("lin-locate");
      await focus("lin-gap=host");
      await page.keyboard.press("Escape");
      await focus("lin-locate");
      await open("lin-positions");
      assert.equal(await loc("lin-count=proposals").innerText(), "2");
      await checkAnalysisPanel(loc("lineage"), locale + "-start");
      await pick("lin-pick=receipt", a.ndjson);
      await loc("lin-gap=field").waitFor();
      await key("lin-option");
      await focus("lin-pointer");
      assert.equal(await loc("lin-pointer").inputValue(), "/order");
      await loc("lin-pointer").press("Enter");
      await loc("lin-gap=saved").waitFor();
      await pick("lin-pick=query", json(a.query));
      await loc("lin-gap=done").waitFor();
      await pick("lin-pick=trace", json(a.trace));
      await loc("lineage-trace=matched").waitFor();
      await open("trace-detail");
      await open("lineage-audit");
      await panel("lineage");
      await pick("lin-pick=receipt", a.ndjson + '\n{"bad":');
      await loc("lin-status=A")
        .filter({ hasText: String(a.ndjson.split("\n").length + 1) })
        .waitFor();
      assert.equal(await loc("lin-count=committed").innerText(), "1");
      await pick("lin-pick=query", json(duplicate.query));
      await key("lin-cancel");
      await focus("lin-pick=query");
      await pick("lin-pick=query", json(duplicate.query));
      await key("lin-apply");
      await loc("lin-gap=duplicate").waitFor();
      await open("effect-evidence");
      await panel("lineage-effect");
      await key("lin-undo");
      await focus("lin-receipt=A");
      await loc("lin-gap=done").waitFor();
      await open("lin-files");
      const mark = await download("lin-map");
      await open("lin-prefs");
      await loc("lin-operation").selectOption("write");
      const prefs = await download("lin-save");
      await panel("lin-prefs");
      await key("lin-clear");
      await focus("lin-notice");
      await pick("lin-load", prefs);
      await page.waitForFunction(
        () => document.querySelector<HTMLSelectElement>("[data-lin-operation]")?.value === "write",
      );
      await open("lin-files");
      await pick("lin-restore", mark, a.ndjson, json(a.trace));
      await loc("lin-missing").waitFor();
      assert.equal(await loc("lin-pointer").inputValue(), "");
      await pick("lin-restore", mark, a.ndjson, json(a.trace), json(a.query));
      await key("lin-apply");
      await loc("lin-missing").waitFor({ state: "detached" });
      await loc("lin-pointer").fill("/order");
      await loc("lin-pointer").press("Enter");
      await loc("lin-gap=done").waitFor();
      await key("lin-keep");
      await loc("lin-history=replay").waitFor();
      await pick("review-open=B", b.raw);
      await loc("review-task").press("Space");
      const second = loc("lin-side=B");
      for (const k of ["receipt", "query"] as const) {
        const [f] = await Promise.all([
          page.waitForEvent("filechooser"),
          second.locator("[data-lin-pick=" + k + "]").press("Enter"),
        ]);
        await f.setFiles({ name: "same.json", mimeType: "application/json", buffer: Buffer.from(json(b[k])) });
        if (k === "receipt") await second.locator("[data-lin-gap=field]").waitFor();
        else await second.locator("[data-lin-undo]").waitFor();
      }
      const pointer = second.locator("[data-lin-pointer]");
      await pointer.fill("/order");
      await pointer.press("Enter");
      await loc("lin-comparison=retry").waitFor();
      await checkAnalysisPanel(loc("lineage"), locale + "-paired");
      const counts = await download("lin-counts");
      assert.equal(JSON.parse(counts).counts.committed, 2);
      for (const raw of [counts, mark, prefs])
        assert.doesNotMatch(raw, /private-demo|LOCAL_TEST_ONLY|office|reserve|order|test-host/);
      await key("lin-clear");
      await open("handover");
      await open("turn-share");
      await loc("turn-access").selectOption("write");
      await pick("turn-open=A", a.raw.replace('"round": 1', '"round": 5'));
      await loc("lin-jump=A").waitFor();
      await open("lineage");
      await key("lin-jump=A");
      await focus("lin-receipt=A");
      assert.equal(await loc("lin-call=A").inputValue(), "1");
      await page.evaluate(() => {
        const fn = Blob.prototype.arrayBuffer;
        Blob.prototype.arrayBuffer = async function () {
          Blob.prototype.arrayBuffer = fn;
          await new Promise<void>((done) => window.addEventListener("release", () => done(), { once: true }));
          return fn.call(this);
        };
      });
      await pick("lin-receipt=A", a.ndjson);
      await page.locator("[data-lin-status=A][aria-busy=true]").waitFor();
      await key("lin-clear");
      await page.evaluate(() => window.dispatchEvent(new Event("release")));
      await focus("lin-notice");
      await page.evaluate(
        () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
      );
      assert.equal(await loc("lin-pointer").count(), 0);
      assert.equal(await loc("lin-apply").count(), 0);
      assert.deepEqual(errors, []);
    });
  assert.equal(titles.size, APP_LOCALES.length);
});
