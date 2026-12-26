import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";
import { DEFAULT_RECIPE_FORM } from "@/features/finetune/setup-state";

const baseURL = process.env.BENCHMARK_BROWSER_BASE_URL || "http://127.0.0.1:3011";

test("recipe editing protects incomplete values, preserves manual edits on undo and retries an unchanged request", async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ baseURL, locale: "en-US", reducedMotion: "reduce" });
  const summary = {
    datasets: [{ id: "data", label: "Notes", format: "chat-jsonl", sampleCount: 128 }],
    localTargets: [{ id: "local", label: "Local", modelDefault: "qwen", provider: "local" }],
    recipes: [
      {
        ...DEFAULT_RECIPE_FORM,
        id: "prior",
        label: "Earlier",
        baseTargetId: "local",
        datasetId: "data",
        adapterName: "notes-v1",
        batchSize: 1,
        epochs: 2,
        seed: 74,
      },
    ],
    jobs: [],
    operations: [],
    adapters: [],
  };
  const requests: Record<string, unknown>[] = [];
  await page.route("**/*", async (route) => {
    const req = route.request(),
      url = new URL(req.url());
    if (url.origin !== new URL(baseURL).origin) return route.abort();
    if (url.pathname === "/api/finetune") {
      if (req.method() === "GET") return route.fulfill({ json: { summary } });
      const payload = req.postDataJSON();
      requests.push(payload);
      if (requests.length === 1)
        return route.fulfill({ status: 503, json: { ok: false, error: "Unable to save." } });
      return route.fulfill({
        json: { ok: true, summary: { ...summary, recipes: [{ ...payload, id: "retry" }] } },
      });
    }
    return req.method() === "GET" ? route.continue() : route.abort();
  });
  await page.goto("/fine-tune");
  await page.locator(".tune-rail button").nth(1).click();
  await page.locator(".rp-identity input").first().fill("New recipe");
  const adapter = page.locator(".rp-identity input").last();
  await adapter.fill("notes-v1");
  await page.locator(".rp-warning").waitFor();
  await adapter.fill("notes-v2");
  const save = page.locator(".rp-submit .mw-primary");
  const numeric = (key: string) => page.locator('.rp-value input[name="' + key + '"]');
  await page.locator(".rp-toggle").click();
  await page.locator(".rp-head input").check();
  await page.locator('.rp-options [name="seed"]').uncheck();
  assert.ok(await save.isDisabled());
  await page.locator(".rp-actions .mw-primary").click();
  assert.equal(await numeric("epochs").inputValue(), "2");
  await numeric("batchSize").press("ArrowUp");
  await numeric("batchSize").press("Tab");
  await page.locator(".rp-status button").click();
  assert.equal(await numeric("batchSize").inputValue(), "2");
  assert.equal(await numeric("epochs").inputValue(), String(DEFAULT_RECIPE_FORM.epochs));
  await numeric("sequenceLength").fill("");
  await numeric("sequenceLength").press("Tab");
  assert.ok(await save.isDisabled());
  await page.locator(".rp-preview[hidden]").waitFor({ state: "attached" });
  await page.locator(".rp-switch button").last().click();
  await page.locator(".rp-errors button").first().click();
  await page.waitForFunction(() => document.activeElement?.getAttribute("name") === "sequenceLength");
  await page.keyboard.press("Escape");
  assert.equal(await numeric("sequenceLength").inputValue(), String(DEFAULT_RECIPE_FORM.sequenceLength));
  await numeric("learningRate").fill("3e-5");
  await save.click();
  await page.locator('.mw-feedback[role="alert"]').waitFor();
  assert.equal(requests.length, 1);
  assert.equal(requests[0].action, "save-recipe");
  assert.equal(requests[0].seed, DEFAULT_RECIPE_FORM.seed);
  assert.equal(requests[0].learningRate, 0.00003);
  assert.equal(requests[0].adapterName, "notes-v2");
  await save.click();
  await page.locator(".tune-rail button[aria-pressed=true]").filter({ hasText: "Stage job" }).waitFor();
  assert.deepEqual(requests, [requests[0], requests[0]]);
});
