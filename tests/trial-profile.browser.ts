import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { chromium, webkit } from "playwright";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";
import { check, options } from "../scripts/local-device-check.mjs";
import { choiceLifetime, ticketLifetime } from "../features/benchmark/trial-profile";

test("Choose a local model before generation, cancel, reject stale selections and check results in five locales", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const base = process.env.BENCHMARK_BROWSER_BASE_URL || "http://127.0.0.1:3481";
  const label = "test-lab/receipt-model:0.8b";
  const cfg = options([
    "--model",
    label,
    "--local-execution",
    "--verify-artifact",
    "--workload",
    "mixed",
    "--levels",
    "1",
    "--requests",
    "4",
    "--windows",
    "1",
    "--pressure-limit",
    "warning",
    "--timeout-ms",
    "60000",
    "--max-seconds",
    "100",
  ]);
  assert.ok(cfg);
  // An interrupted test can truthfully return a receipt without any inference.
  const stopped = await check({ ...cfg, requireLocalGuard: true }, AbortSignal.abort(), () => ({
    level: "normal",
    sensor: "darwin-vm",
  }));
  for (const [locale, width] of [
    ["zh-CN", 1280],
    ["en", 320],
    ["ko", 688],
    ["ja", 1040],
    ["zh-TW", 460],
  ] as const) {
    const page = await browser.newPage({
      locale,
      viewport: { width, height: 1300 },
      colorScheme: width > 700 ? "light" : "dark",
      reducedMotion: "reduce",
    });
    page.setDefaultTimeout(20000);
    let starts = 0,
      shown = 0,
      revoked = 0,
      scenario = "pressure";
    const errors: string[] = [];
    let resume!: () => void;
    const pending = new Promise<void>((resolve) => {
      resume = resolve;
    });
    const choice = randomUUID(),
      ticket = randomUUID();
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/api/benchmarks/device-check", async (route) => {
      const req = route.request(),
        h = req.headers(),
        action = h["x-device-action"];
      if (
        req.method() !== "POST" ||
        req.postData() ||
        JSON.stringify(h).includes(label) ||
        h["x-device-protocol"] !== "2"
      )
        errors.push("private configuration sent");
      if (action === "available") return route.fulfill({ json: { enabled: true, protocol: 2 } });
      if (action === "catalog") {
        shown++;
        return route.fulfill({
          json: {
            options: [{ id: choice, label, bytes: 1386519426, quantization: "Q8_0" }],
            excluded: 2,
            ttlMs: choiceLifetime,
          },
        });
      }
      if (action === "prepare") {
        if (
          h["x-device-choice"] !== choice ||
          h["x-device-language"] !== "zh" ||
          h["x-device-profile"] !== "extended"
        )
          errors.push("wrong recipe");
        return route.fulfill({ json: { ticket, ttlMs: ticketLifetime, version: "0.30.1" } });
      }
      if (action === "stop") {
        revoked++;
        return route.fulfill({ json: { requested: true } });
      }
      if (action === "start" && h["x-device-confirm"] === "local-ollama" && h["x-device-ticket"] === ticket) {
        starts++;
        if (scenario === "delay") await pending;
        else if (scenario === "wrong")
          return route.fulfill({ json: { ...stopped.summary, modelHash: "f".repeat(64) } });
        else if (scenario === "pressure") return route.fulfill({ status: 412, json: { reason: "pressure" } });
        return route.fulfill({ json: stopped.summary }).catch(() => {});
      }
      errors.push("unexpected request");
      return route.abort();
    });
    await page.goto(base + "/benchmarks/device-check");
    await page.waitForFunction((l) => document.documentElement.lang === l, locale);
    const section = page.locator("[data-local-trial]");
    const by = (key: string) => section.locator("[data-trial-" + key + "]");
    const enter = (key: string) => by(key).press("Enter");
    const verify = async () => {
      await enter("list");
      await by("model").selectOption(choice);
      await by("profile").selectOption("extended");
      await enter("prepare");
      await by("start").waitFor();
      assert.ok(await by("start").isDisabled());
      await section.getByRole("checkbox").press("Space");
      assert.ok(await by("start").isEnabled());
    };
    await section.waitFor();
    assert.equal(shown, 0);
    await verify();
    assert.equal(starts, 0);
    await checkAnalysisPanel(section, "trial-profile-" + locale);
    await enter("list");
    await by("model").waitFor();
    assert.equal(await by("start").count(), 0);
    assert.equal(await by("model").inputValue(), "");
    await verify();
    await enter("start");
    await section.locator('[data-trial-status="pressure"]').waitFor();
    assert.equal(starts, 1);
    assert.ok(revoked > 0);
    if (locale === "zh-CN") {
      scenario = "delay";
      await verify();
      await enter("start");
      await section.locator('[data-trial-status="start"]').waitFor();
      assert.ok(await page.locator(".device-import.primary input").isDisabled());
      await enter("stop");
      resume();
      await section.locator('[data-trial-status="uncertain"]').waitFor();
      assert.equal(await page.locator(".device-result").count(), 0);
      scenario = "wrong";
      await verify();
      await enter("start");
      await section.locator('[data-trial-status="invalid"]').waitFor();
      scenario = "done";
      await verify();
      await enter("start");
      await page.locator(".device-result").waitFor();
      assert.equal(await section.count(), 0);
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
});
