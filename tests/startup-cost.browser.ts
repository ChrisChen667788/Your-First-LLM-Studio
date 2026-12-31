import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { chromium, webkit } from "playwright";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";
import { costFixtures } from "./fixtures/startup-cost";

const upload = (data: unknown, name = "cost.json") => ({
  name,
  mimeType: "application/json",
  buffer: Buffer.from(JSON.stringify(data)),
});
const origin = process.env.BENCHMARK_BROWSER_BASE_URL ?? "http://127.0.0.1:3011";

test("26–50 · compare two cold/resident pairs locally, change habits and recover with keyboard", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const titles = new Set<string>();
  for (const locale of ["zh-CN", "en", "zh-TW", "ko", "ja"]) {
    const page = await browser.newPage({
      locale,
      viewport: { width: 320, height: 980 },
      serviceWorkers: "block",
      reducedMotion: "reduce",
      colorScheme: ["en", "ko"].includes(locale) ? "dark" : "light",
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
    const { base, other } = costFixtures();
    await first.setInputFiles(upload(base.cold));
    const outer = page.locator('[data-load="insights"]');
    await outer.locator(":scope > summary").press("Enter");
    await outer.locator("select").first().selectOption("startup");
    await outer.locator('[data-startup-run="A"]').waitFor();
    await second.setInputFiles(upload(base.warm));
    await outer.locator("[data-probe-comparison] > summary").press("Enter");

    const panel = outer.locator("[data-cost]");
    const toggle = panel.locator(":scope > summary");
    await toggle.press("Enter");
    titles.add(await toggle.innerText());
    const pick = panel.locator("[data-cost-files]");
    const choose = panel.locator("[data-cost-open]");
    const clear = panel.locator("[data-cost-clear]");
    const total = panel.locator("[data-cost-total]");
    const cold = panel.locator("[data-cost-cold]");
    const metric = panel.locator("[data-cost-goal]");
    const estimate = panel.locator("[data-cost-estimate]");
    const delta = panel.locator("[data-cost-delta]");
    const share = panel.locator("[data-cost-export]");
    const save = share.locator("button");

    await pick.setInputFiles(upload(other.cold));
    await panel.locator("[data-cost-error=count]").waitFor();
    const [picker] = await Promise.all([page.waitForEvent("filechooser"), choose.press("Enter")]);
    await picker.setFiles([upload(other.warm), upload(other.cold)]);
    await estimate.waitFor();
    assert.match((await delta.innerText()).replaceAll(",", ""), /-7 s/);
    assert.ok(await panel.locator("[data-cost-review]").isVisible());
    await panel.locator("[data-cost-readings] > summary").press("Enter");
    const readings = panel.locator("[data-cost-readings]");
    assert.match(await readings.innerText(), /Q4_K_M.*Q5_K_M/);
    assert.match(await readings.innerText(), /7 \/ 8/);
    await metric.selectOption("first");
    await total.fill("3");
    await cold.fill("4");
    assert.equal(await cold.getAttribute("aria-invalid"), "true");
    assert.equal(await estimate.count(), 0);
    assert.equal(await share.count(), 0);
    assert.ok(await panel.getByRole("alert").isVisible());
    await cold.fill("1");
    assert.equal(await delta.innerText(), "0 ms");
    assert.equal(await panel.locator("[data-cost-outcome]").count(), 3);
    await panel.locator('[data-cost-try="2"]').press("Enter");
    assert.equal(await cold.inputValue(), "2");
    assert.match((await delta.innerText()).replaceAll(",", ""), /\+1\.5 s/);
    await pick.setInputFiles([upload(base.cold), upload(base.warm)]);
    await panel.locator("[data-cost-error=same]").waitFor();
    assert.equal(await cold.inputValue(), "2");
    assert.equal(await metric.inputValue(), "first");
    await checkAnalysisPanel(panel, "startup-cost-" + locale);
    await share.locator("summary").press("Enter");
    const [download] = await Promise.all([page.waitForEvent("download"), save.press("Enter")]);
    const data = await readFile(await download.path(), "utf8");
    assert.equal(data, await share.locator("pre").innerText());
    assert.doesNotMatch(data, /digest|modelHash|chip|runId|startedAt|Q[45]|Fixture|[a-f0-9]{32}/i);
    assert.equal(JSON.parse(data).estimate.candidateMinusBaseMs, 1500);
    if (locale === "en") {
      await page.evaluate(() => {
        const original = URL.createObjectURL;
        URL.createObjectURL = () => {
          URL.createObjectURL = original;
          throw new Error("fixture");
        };
      });
      await save.press("Enter");
      await share.getByRole("alert").waitFor();
      assert.equal(await share.locator("pre").innerText(), data);
    }
    if (locale === "en") {
      other.cold.elapsedMs += 7000;
      Object.assign(other.cold.warmup, { elapsedMs: 10100, endedMs: 10100, serviceMs: 10070.807 });
      await pick.setInputFiles([upload(other.warm), upload(other.cold)]);
      await panel.locator("[data-cost-error]").waitFor({ state: "detached" });
      await total.fill("10000");
      await cold.fill("10000");
      await panel.locator("[data-cost-day=candidate]").waitFor();
      assert.equal(await panel.locator("[data-cost-day=base]").count(), 0);
      assert.equal(await metric.inputValue(), "first");
      await metric.selectOption("total");
      assert.ok(await panel.locator("[data-cost-day=candidate]").isVisible());
      await cold.fill("2");
      await total.fill("3");
      await metric.selectOption("first");
    }
    other.cold.warmup.firstVisibleMs = null;
    await pick.setInputFiles([upload(other.warm), upload(other.cold)]);
    await panel.locator("[data-cost-unavailable]").waitFor();
    assert.equal(await metric.inputValue(), "total");
    assert.equal(await total.inputValue(), "3");
    assert.equal(await cold.inputValue(), "2");
    // Playwright may retarget option actions to its still-enabled select.
    const firstOption = metric.locator("option[value=first]");
    assert.ok(
      await firstOption.evaluate(
        (option: HTMLOptionElement) => option.disabled && option.matches(":disabled") && !option.selected,
      ),
    );
    assert.equal(await metric.locator("option[value=total]:checked:enabled").count(), 1);
    if (locale === "en") {
      await page.evaluate(() => {
        const read = File.prototype.text;
        File.prototype.text = async function () {
          const value = await read.call(this);
          if (this.name === "slow.json")
            await new Promise<void>((resolve) => {
              document.addEventListener("resume-cost", () => resolve(), { once: true });
              document.documentElement.setAttribute("data-cost-wait", "");
            });
          return value;
        };
      });
      await pick.setInputFiles([upload(other.warm), upload(other.cold, "slow.json")]);
      await page.locator("[data-cost-wait]").waitFor({ state: "attached" });
      assert.ok(await save.isDisabled());
    }
    await clear.press("Enter");
    if (locale === "en")
      await page.evaluate(
        () =>
          new Promise<void>((resolve) => {
            document.dispatchEvent(new Event("resume-cost"));
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
          }),
      );
    assert.ok(await choose.evaluate((node) => document.activeElement === node));
    assert.equal(await estimate.count(), 0);
    assert.equal(await outer.locator("[data-probe-readings]").count(), 1);
    assert.deepEqual(errors, []);
    await page.close();
  }
  assert.equal(titles.size, 5);
});
