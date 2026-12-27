import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { chromium, webkit } from "playwright";
import { check, options } from "../scripts/local-device-check.mjs";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

test("controller pressure recovery is manual, cancellable and creates independent recipes only on fresh checks", async (t) => {
  const cfg = options([
    "--model",
    "fixture",
    "--pressure-limit",
    "warning",
    "--workload",
    "mixed",
    "--windows",
    "2",
    "--requests",
    "4",
    "--levels",
    "1,2",
  ])!;
  const { summary } = await check(cfg, AbortSignal.abort(), () => ({ sensor: "darwin-vm", level: "warning" }));
  assert.equal(summary.stopped, "memory-pressure");
  const input = { name: "stopped.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(summary)) };
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const base = process.env.BENCHMARK_BROWSER_BASE_URL || "http://127.0.0.1:3011";
  for (const [locale, width] of [
    ["zh-CN", 1380],
    ["en", 1090],
    ["ja", 770],
    ["ko", 390],
    ["zh-TW", 320],
  ] as const) {
    const page = await browser.newPage({
      locale,
      reducedMotion: "reduce",
      viewport: { width, height: 1500 },
      colorScheme: width < 400 ? "dark" : "light",
    });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    let action = "normal",
      n = 0;
    let unblock: () => void = () => {};
    const stopped = new Promise<void>((resolve) => {
      unblock = resolve;
    });
    await page.route("**/api/benchmarks/device-check**", async (route) => {
      const req = route.request();
      const header = req.headers()["x-device-action"];
      if (header === "available") return route.fulfill({ json: { enabled: false } });
      if (req.method() !== "POST" || header !== "pressure" || req.postData() || !req.url().endsWith("/pressure"))
        errors.push("unexpected request");
      n++;
      const current = action;
      if (current === "hold") await stopped;
      if (current === "disabled") return route.fulfill({ status: 403, json: { enabled: false } });
      return route.fulfill({
        json:
          current === "missing"
            ? {}
            : {
                at: Date.now() - (current === "stale" ? 31000 : 0),
                level: current === "warning" ? "warning" : "normal",
                sensor: "darwin-vm",
              },
      });
    });
    await page.goto(base + "/benchmarks/device-check");
    await page.waitForFunction((l) => document.documentElement.lang === l, locale);
    const load = page.locator(".device-import.primary input");
    await load.setInputFiles(input);
    const pane = page.locator("[data-pressure-recheck]");
    const open = pane.locator("summary");
    await open.press("Enter");
    const status = (s: string) => pane.locator('[data-pressure-status="' + s + '"]').waitFor();
    await status("idle");
    assert.equal(n, 0);
    assert.equal(await pane.locator("[data-retry-original]").innerText(), "17");
    assert.equal(await pane.locator("[data-retry-short]").innerText(), "3");
    const once = pane.locator('[data-sample="once"]');
    const series = pane.locator('[data-sample="series"]');
    const prepare = pane.locator("[data-prepare-retry]");
    const confirm = pane.locator("[data-pressure-confirm]");
    await once.press("Enter");
    await status("single");
    assert.equal(await prepare.count(), 0);
    if (locale === "zh-CN") {
      for (action of ["warning", "missing", "disabled", "stale"]) {
        await once.press("Enter");
        await status(action);
      }
      action = "hold";
      await series.press("Enter");
      await pane.locator("[data-cancel-sample]").press("Enter");
      unblock();
      await status("cancelled");
      action = "normal";
    }
    await series.press("Enter");
    await status("stable");
    assert.equal(await pane.locator("time").count(), 3);
    assert.ok(await prepare.isDisabled());
    await checkAnalysisPanel(pane, "pressure-recovery-" + locale);
    await confirm.press("Space");
    if (locale === "zh-CN") {
      action = "warning";
      await prepare.press("Enter");
      await status("warning");
      assert.equal(await pane.locator("code").count(), 0);
      action = "normal";
      await series.press("Enter");
      await status("stable");
      await confirm.press("Space");
      await pane.locator("[data-retry-mode]").selectOption("original");
      assert.ok(await prepare.isDisabled());
      await confirm.press("Space");
    }
    await prepare.press("Enter");
    await pane.locator("[data-retry-download]").waitFor();
    const [file] = await Promise.all([
      page.waitForEvent("download"),
      pane.locator("[data-retry-download]").press("Enter"),
    ]);
    const value = JSON.parse(readFileSync(await file.path(), "utf8"));
    assert.equal(value.originRunId, summary.runId);
    assert.equal(value.recipe.requests, locale === "zh-CN" ? 4 : 2);
    assert.ok((await pane.locator("code").innerText()).includes(file.suggestedFilename()));
    await load.setInputFiles(input);
    await pane.locator("[data-retry-download]").waitFor({ state: "detached" });
    assert.deepEqual(errors, []);
    await page.close();
  }
});
