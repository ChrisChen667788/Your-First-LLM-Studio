import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { chromium, webkit, type Page } from "playwright";
import { check, options } from "../scripts/local-device-check.mjs";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

// Hold a response past cancellation. Unlike a normal fetch, this fixture resolves
// after abort so a missing stale-response guard can still change the UI.
async function holdPressure(page: Page) {
  await page.evaluate(() => {
    const original = window.fetch;
    const state = document.body.dataset;
    delete state.latePressure;
    window.fetch = (input, init) => {
      if (new Headers(init?.headers).get("x-device-action") !== "pressure")
        return original(input, init);
      window.fetch = original;
      return new Promise<Response>(resolve => {
        state.latePressure = "pending";
        init!.signal!.addEventListener("abort", () => { state.latePressure = "aborted"; }, {once:true});
        window.addEventListener("finish-late-pressure", () => {
          resolve(Response.json({ at:Date.now(), level:"warning", sensor:"darwin-vm" }));
        }, {once:true});
      });
    };
  });
}

async function finishPressure(page: Page) {
  await page.waitForFunction(() => document.body.dataset.latePressure === "aborted", undefined, {timeout:3000});
  await page.evaluate(async () => {
    window.dispatchEvent(new Event("finish-late-pressure"));
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
  });
}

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

      // 3.42.3 Page Visibility transition cancels the pending sample and discards late pressure.
      await holdPressure(page);
      await series.press("Enter");
      await page.waitForFunction(() => document.body.dataset.latePressure === "pending");
      await page.evaluate(() => {
        Object.defineProperty(document, "visibilityState", {value:"hidden", configurable:true});
        document.dispatchEvent(new Event("visibilitychange"));
        Reflect.deleteProperty(document, "visibilityState");
        document.dispatchEvent(new Event("visibilitychange"));
      });
      await status("cancelled");
      await once.press("Enter");
      await status("single");
      await finishPressure(page);
      assert.equal(await pane.locator('[data-pressure-status="single"]').count(), 1);
      assert.equal(await pane.locator("time").count(), 1);

      // Closing the panel is another cancellation boundary.
      await holdPressure(page);
      await once.press("Enter");
      await page.waitForFunction(() => document.body.dataset.latePressure === "pending");
      await open.press("Enter");
      await once.waitFor({state:"detached"});
      await finishPressure(page);
      await open.press("Enter");
      await status("idle");
      assert.equal(await pane.locator("time").count(), 0);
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
    if (locale === "zh-CN") {
      // 3.46.3 Swap the report while checking the previous recipe for a retry.
      const next = options(["--model", "another", "--workload", "mixed", "--requests", "2",
        "--levels", "1", "--windows", "1", "--pressure-limit", "warning"])!;
      const replacement = await check(next, AbortSignal.abort(), () => ({ sensor: "darwin-vm", level: "warning" }));
      assert.notEqual(replacement.summary.runId, summary.runId);
      await open.press("Enter");
      await status("idle");
      await series.press("Enter");
      await status("stable");
      await confirm.press("Space");
      await holdPressure(page);
      await prepare.press("Enter");
      await page.waitForFunction(() => document.body.dataset.latePressure === "pending");
      await load.setInputFiles({...input, buffer:Buffer.from(JSON.stringify(replacement.summary))});
      await prepare.waitFor({state:"detached"});
      await open.press("Enter");
      await status("idle");
      assert.equal(await pane.locator("[data-retry-original]").innerText(), "3");
      await finishPressure(page);
      assert.equal(await pane.locator('[data-pressure-status="idle"]').count(), 1);
      assert.equal(await pane.locator("time").count(), 0);
      assert.equal(await pane.locator("[data-retry-download]").count(), 0);
      assert.equal(await confirm.count(), 0);
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
});
