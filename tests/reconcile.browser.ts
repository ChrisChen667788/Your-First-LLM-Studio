import { readFile } from "node:fs/promises";
import test from "node:test";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { APP_LOCALES } from "@/lib/i18n";
import { walkthrough } from "@/features/benchmark/reconcile-example";
import { exampleExecution } from "./fixtures/lineage-sample";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

const base = process.env.BENCHMARK_BROWSER_BASE_URL ?? "http://127.0.0.1:3011";
test("9.229 · open ordinary files, scope a conflict and reuse a mapping without sending data", async (t) => {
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
      const [chat, host, query] = walkthrough;
      await open("reconcile");
      titles.add(await loc("reconcile").locator(":scope > summary").innerText());
      await key("rc-demo");
      await loc("rc-gap=needHost").waitFor();
      assert.equal(await loc("rc-count=proposals").innerText(), "2");
      await key("rc-demo");
      await loc("rc-gap=needQuery").waitFor();
      assert.equal(await loc("rc-count=dispatched").innerText(), "1");
      await key("rc-demo");
      await loc("rc-gap=covered").waitFor();
      assert.equal(await loc("rc-count=active").innerText(), "1");
      await panel("reconcile");
      await key('rc-remove="3"');
      await loc("rc-gap=needQuery").waitFor();
      assert.equal(await loc("rc-count=active").getAttribute("data-empty"), "true");
      await key("rc-clear");
      await focus("rc-status");
      await pick("rc-open", chat, host, query);
      await loc("rc-apply=host").waitFor();
      const col = loc("rc-field=dispatchId");
      await col.press("Home");
      await col.press("End");
      assert.equal(await col.inputValue(), "4");
      await key("rc-save=host");
      await loc("rc-reuse=host").waitFor();
      await key("rc-apply=host");
      await loc("rc-gap=needQuery").waitFor();
      await key("rc-apply=query");
      await loc("rc-gap=covered").waitFor();
      await panel("rc-report");
      await key("rc-share");
      await panel("rc-redacted");
      const sample = await download("rc-download");
      assert.doesNotMatch(sample, /shop|submit|2026|op-01|req-01|send-01/);
      await key("rc-finish");
      await key("rc-next");
      await focus("rc-status");
      await pick("rc-open", chat, host.replace("shop", "other"));
      await key("rc-reuse=host");
      await key("rc-apply=host");
      await loc("rc-gap=conflict").waitFor();
      await key("rc-finish");
      await loc("rc-delta").waitFor();
      await key("rc-jump");
      await focus("rc-positions");
      await page.keyboard.press("Escape");
      await focus("rc-jump");
      await checkAnalysisPanel(loc("reconcile"), locale + "-conflict");
      await pick("rc-open", "a,a,b\n1,2,3");
      await focus("rc-status");
      await loc("rc-gap=conflict").waitFor();
      await key("rc-clear");
      await pick("rc-open", sample);
      await loc("rc-redacted").waitFor();
      assert.equal(await loc("rc-report").count(), 0);
      await key("rc-clear");
      await pick("rc-open", host.replace("dispatchId", "attemptId"));
      await key("rc-reuse=host");
      assert.ok(await loc("rc-apply=host").isDisabled());
      await checkAnalysisPanel(loc("rc-table=host"), locale + "-mapping");
      await loc("rc-confirm=dispatchId").press("Space");
      await key("rc-forget");
      await key("rc-clear");
      const saved = await page.evaluate(() =>
        Object.keys(localStorage).filter((k) => k.startsWith("studio.reconcile.")),
      );
      assert.deepEqual(saved, []);
      await page.evaluate(() => {
        const read = FileReader.prototype.readAsArrayBuffer;
        FileReader.prototype.readAsArrayBuffer = function (blob) {
          FileReader.prototype.readAsArrayBuffer = read;
          window.addEventListener("release", () => read.call(this, blob), { once: true });
        };
      });
      await pick("rc-open", chat);
      await key("rc-clear");
      await page.evaluate(() => window.dispatchEvent(new Event("release")));
      await focus("rc-status");
      await page.evaluate(
        () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
      );
      assert.equal(await loc("rc-report").count(), 0);
      await open("reconcile");
      await pick("review-open=A", exampleExecution().raw);
      await open("lineage");
      await key("lin-raw");
      await page.locator("[data-reconcile]>summary:focus").waitFor();
      await loc("rc-open").waitFor();
      assert.deepEqual(errors, []);
    });
  assert.equal(titles.size, APP_LOCALES.length);
});
