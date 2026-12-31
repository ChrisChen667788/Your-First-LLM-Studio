import { readFile } from "node:fs/promises";
import test from "node:test";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { APP_LOCALES } from "@/lib/i18n";
import { sample, finalRules } from "./fixtures/handover-sample";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

const base = process.env.BENCHMARK_BROWSER_BASE_URL ?? "http://127.0.0.1:3011";
test("9.209 · follow original tool results into the next request", async (t) => {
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
      page.setDefaultTimeout(8000);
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

      const a = sample(),
        b = sample("B");
      await pick("review-open=A", a.host);
      await open("handover");
      titles.add(await loc("handover").locator(":scope > summary").innerText());
      await pick("turn-open=A", JSON.stringify({ request: a.request, response: JSON.parse(a.repeat) }));
      await key("turn-cancel=A");
      await focus("turn-open=A");
      await pick("turn-open=A", a.missing);
      await loc("turn-gap=request").waitFor();
      await key("turn-locate=A");
      await focus("turn-gap=request");
      await page.keyboard.press("Escape");
      await focus("turn-locate=A");
      await checkAnalysisPanel(loc("handover"), locale + "-missing");
      await pick("turn-open=A", a.raw);
      await key("turn-apply=A");
      await loc("turn-gap=server").waitFor();
      await key("turn-undo=A");
      await focus("turn-open=A");
      await loc("turn-gap=request").waitFor();
      await pick("turn-open=A", a.wrapped);
      await key("turn-apply=A");
      await open("handover-field");
      await loc("field-source").fill("/order");
      await loc("field-target").fill("/data/order");
      await key("field-apply");
      await focus("field-result=matched");
      await panel("handover-field");
      await pick("turn-open=A", a.raw);
      await key("turn-apply=A");
      await open("rule");
      await loc("rule-input").fill(finalRules);
      await key("rule-save");
      await open("rule");
      await open("turn-extra=A");
      await pick("turn-add=server", JSON.stringify(a.server));
      await loc("handover-input=matched").waitFor();
      await open("input-details");
      await panel("handover-input");
      await pick("turn-add=answer", a.answer);
      await loc("turn-answer=pass").waitFor();
      const bookmark = await download("turn-map=A");
      assert.equal(JSON.parse(bookmark).format, "studio.turn-files.v1");
      await pick("turn-add=answer", JSON.stringify({ ...JSON.parse(a.answer), response: JSON.parse(a.repeat) }));
      await key("turn-apply=A");
      await loc('turn-repeat="1"').waitFor();
      await open("turn-share");
      await loc("turn-access").selectOption("write");
      await loc("turn-risk=returned").waitFor();
      const recipe = await download("turn-save");
      assert.equal(JSON.parse(recipe).access, "write");
      await panel("turn-share");
      await key("turn-clear");
      await focus("turn-notice");
      assert.equal(await loc("turn-status-code").count(), 0);
      await pick("turn-load", recipe);
      await focus("turn-notice");
      assert.equal(await loc("turn-access").inputValue(), "write");
      await pick("turn-restore=A", bookmark, a.answer, a.raw);
      await loc("turn-missing=A").waitFor();
      await loc("turn-answer=pass").waitFor();
      assert.equal(await loc("handover-input").count(), 0);
      await pick("turn-restore=A", a.raw, a.answer, JSON.stringify(a.server), bookmark);
      await key("turn-apply=A");
      await loc("handover-input=matched").waitFor();
      await pick("review-open=B", b.host);
      await loc("review-task").press("Space");
      await pick("turn-open=B", b.raw);
      await loc("turn-comparison=input").waitFor();
      await open("turn-extra=B");
      await pick("turn-add=server", JSON.stringify(b.server));
      await loc("turn-comparison=aligned").waitFor();
      assert.equal(await loc("handover-input=matched").count(), 2);
      await panel("handover");
      const summary = await download("turn-counts");
      assert.equal(JSON.parse(summary).counts.effective, 2);
      assert.equal(JSON.parse(summary).counts.answer, 1);
      assert.equal(JSON.parse(summary).counts.repeat, 0);
      for (const raw of [recipe, bookmark, summary])
        assert.doesNotMatch(raw, /LOCAL_TEST_ONLY|lookup|model-A|synthetic|sku|0012"|order/);
      await key("turn-clear");
      await pick("turn-open=A", a.chain);
      await loc("turn-chain=missing").waitFor();
      await open("turn-extra=A");
      await pick("turn-add=parent", ...a.parents);
      await loc("turn-chain=linked").waitFor();
      await loc("turn-branch=A").selectOption({ index: 1 });
      assert.match(await loc("turn-path=A").innerText(), /#3 → #2/);
      await pick("turn-add=answer", a.repeat);
      await loc('turn-repeat="1"').waitFor();
      assert.match(await loc("turn-path=A").innerText(), /#3 → #2/);
      const preview = JSON.parse(await download("turn-counts")).counts;
      assert.equal(preview.answer, 0);
      assert.equal(preview.repeat, 0);
      await page.evaluate(() => {
        const fn = Blob.prototype.arrayBuffer;
        Blob.prototype.arrayBuffer = async function () {
          Blob.prototype.arrayBuffer = fn;
          await new Promise<void>((done) => window.addEventListener("release", () => done(), { once: true }));
          return fn.call(this);
        };
      });
      await pick("turn-open=A", a.raw);
      await page.locator("[data-turn-status=A][aria-busy=true]").waitFor();
      await key("turn-clear");
      await page.evaluate(() => window.dispatchEvent(new Event("release")));
      await focus("turn-notice");
      await page.evaluate(
        () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
      );
      assert.equal(await loc("turn-apply").count(), 0);
      assert.equal(await loc("turn-status-code").count(), 0);
      assert.equal(await loc("review-call").count(), 2);
      assert.equal(
        await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]).includes("LOCAL_TEST_ONLY")),
        false,
      );
      assert.deepEqual(errors, []);
    });
  assert.equal(titles.size, APP_LOCALES.length);
});
