import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { chromium, webkit } from "playwright";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";
import { probeFixtures } from "./fixtures/startup-pairs";

const upload = (data: unknown, name = "probe.json") => ({
  name,
  mimeType: "application/json",
  buffer: Buffer.from(JSON.stringify(data)),
});
const origin = process.env.BENCHMARK_BROWSER_BASE_URL ?? "http://127.0.0.1:3011";

test("five locales · keyboard review of resident vs cold starts at 320 px remains local", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const labels = new Set<string>();
  for (const locale of ["zh-CN", "en", "zh-TW", "ko", "ja"]) {
    const page = await browser.newPage({
      locale,
      viewport: { width: 320, height: 980 },
      serviceWorkers: "block",
      reducedMotion: "reduce",
      colorScheme: ["en", "ja"].includes(locale) ? "dark" : "light",
    });
    page.setDefaultTimeout(15000);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/*", (route) => {
      const req = route.request();
      if (new URL(req.url()).origin === new URL(origin).origin) {
        if (req.headers()["x-device-action"] === "available" && !req.postDataBuffer())
          return route.fulfill({ status: 403, json: { enabled: false } });
        if (req.method() === "GET" && !req.headers()["x-device-action"]) return route.continue();
      }
      errors.push(req.method());
      return route.abort();
    });
    await page.goto(origin + "/benchmarks/device-check");
    await page.waitForFunction((l) => document.documentElement.lang === l, locale);
    await page.waitForLoadState("networkidle");
    const first = page.locator(".device-import.primary input");
    const second = page.locator(".device-import:not(.primary) input:not([multiple])");
    const { cold, warm } = probeFixtures();
    const more = probeFixtures(2, 500);
    await first.setInputFiles(upload(warm));
    const outer = page.locator('[data-load="insights"]');
    await outer.locator(":scope > summary").press("Enter");
    await outer.locator("select").first().selectOption("startup");
    await outer.locator('[data-startup-run="A"]').waitFor();
    await second.setInputFiles(upload(cold));
    const panel = outer.locator("[data-probe-comparison]");
    const toggle = panel.locator(":scope > summary");
    await toggle.press("Enter");
    labels.add(await toggle.innerText());
    assert.match(await panel.locator("[data-probe-order]").innerText(), /B → .*A/);
    assert.equal(await outer.locator("[data-startup-delta]").count(), 0);
    const change = panel.locator('[data-probe-metric="first"] strong');
    assert.match((await change.innerText()).replaceAll(",", ""), /-1000 ms/);
    const pick = panel.locator("[data-probe-file]");
    const choose = panel.locator("[data-probe-open]");
    const clear = panel.locator("[data-probe-clear]");
    const [picker] = await Promise.all([page.waitForEvent("filechooser"), choose.press("Enter")]);
    await picker.setFiles([upload(more.warm), upload(more.cold)]);
    await panel.locator('[data-probe-pairs="2"]').waitFor();
    assert.match(await panel.locator("[data-probe-stats]").innerText(), /-250 ms/);
    const budget = panel.locator("[data-probe-budget]");
    await budget.selectOption("5");
    assert.match(await panel.locator("[data-probe-plan]").innerText(), /970.*1800 s/);
    await pick.setInputFiles([upload(cold), upload(warm)]);
    await panel.locator('[data-probe-error="same"]').waitFor();
    assert.equal(await panel.locator("[data-probe-extra]").count(), 1);
    await checkAnalysisPanel(panel, "startup-pairs-" + locale);
    await panel.locator("[data-probe-extra] > summary").press("Enter");
    assert.equal(await panel.locator("[data-probe-readings]:visible").count(), 2);
    const share = panel.locator("[data-probe-export]");
    await share.locator("summary").press("Enter");
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      share.locator("button").press("Enter"),
    ]);
    const saved = await readFile(await download.path(), "utf8");
    assert.equal(saved, await share.locator("pre").innerText());
    assert.doesNotMatch(saved, /runId|modelHash|originRunId|startedAt|artifact|chip|[a-f0-9]{32}/);
    assert.equal(JSON.parse(saved).summary.pairs, 2);
    if (locale === "en") {
      await page.evaluate(() => {
        const read = File.prototype.text;
        File.prototype.text = async function () {
          const value = await read.call(this);
          if (this.name === "delayed.json")
            await new Promise<void>((resolve) => {
              document.addEventListener("resume-probes", () => resolve(), { once: true });
              document.documentElement.setAttribute("data-probe-wait", "");
            });
          return value;
        };
      });
      await pick.setInputFiles([upload(more.warm), upload(more.cold, "delayed.json")]);
      await page.locator("[data-probe-wait]").waitFor({ state: "attached" });
      assert.ok(await share.locator("button").isDisabled());
    }
    await clear.press("Enter");
    if (locale === "en")
      await page.evaluate(
        () =>
          new Promise<void>((resolve) => {
            document.dispatchEvent(new Event("resume-probes"));
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
          }),
      );
    assert.ok(await choose.evaluate((node) => document.activeElement === node));
    assert.equal(await panel.locator("[data-probe-extra],[data-probe-stats]").count(), 0);
    assert.equal(JSON.parse(await share.locator("pre").innerText()).summary.pairs, 1);
    await second.setInputFiles(upload(more.warm));
    await panel.locator("[data-probe-block=state]").waitFor({ state: "attached" });
    await toggle.press("Enter");
    assert.ok(await panel.locator("[data-probe-block=state]").isVisible());
    assert.equal(await panel.locator("[data-probe-metric]").count(), 0);
    assert.deepEqual(errors, []);
    await page.close();
  }
  assert.equal(labels.size, 5);
});
