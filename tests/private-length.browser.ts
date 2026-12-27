import assert from "node:assert/strict";
import test from "node:test";
import { chromium, webkit } from "playwright";
import { agentTargets } from "@/lib/agent/catalog";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

test("optional input check confirms each task and side, blocks both sides on overflow and clears a changed selection", async t => {
  const browser = await (process.env.CONTEXT_WEBKIT ? webkit : chromium).launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "zh-CN", viewport: { width: 320, height: 1620 } });
  const first = agentTargets.find(row => row.execution === "local")!;
  const models = Array.from({ length: 3 }, (_, i) => ({
    ...first, id: "user-endpoint-" + String(i).repeat(24), label: "Fixture " + i,
    baseUrlDefault: "http://127.0.0.1:800" + i + "/v1", modelDefault: "fixture-" + i,
    runtimeOwnership: "user-managed", transport: "openai-compatible", catalogService: "compatible",
  }));
  const calls: Record<string, unknown>[] = [];
  await page.route("**/api/**", async route => {
    const req = route.request();
    if (req.url().endsWith("/input-length")) {
      const input = req.postDataJSON();
      calls.push(input);
      return route.fulfill({ json: input.action === "probe"
        ? { available: true, ticket: "fixture", port: 8000, model: "fixture/model-v1" }
        : { available: true, observation: { position: input.position, side: input.side, rendered: 4000, maximum: 4096 } } });
    }
    const variants = Object.fromEntries(models.map(m => [JSON.stringify([m.id, "standard"]), m.id]));
    const destinations = Object.fromEntries(models.map(m =>
      [JSON.stringify([m.id, "standard"]), new URL(m.baseUrlDefault).origin + " · " + m.modelDefault]));
    return route.fulfill({ json: { ok: true, targets: models, regressions: [], sessions: [], promptSets: [], variants, destinations } });
  });
  await page.goto(new URL("/benchmarks/upgrade", process.env.BENCHMARK_BROWSER_BASE_URL || "http://localhost:3011").href);
  const choices = page.locator("[data-model-choice]");
  const panel = page.locator("#private-length");
  const summary = panel.locator(":scope > summary");
  const confirm = panel.locator("[data-length-confirm]");
  const button = panel.locator("[data-length-side='0'] button");
  const languages = process.env.CONTEXT_LANGUAGES ? ["zh-CN", "zh-TW", "en", "ko", "ja"] : ["zh-CN"];
  for (const lang of languages) {
    if (lang !== "zh-CN") {
      await page.evaluate(lang => localStorage.setItem("agent-ui-locale", lang), lang);
      await page.reload();
      await page.locator('html[lang="' + lang + '"]').waitFor();
    }
    await choices.first().selectOption(models[0].id);
    await choices.nth(1).selectOption(models[1].id);
    const start = calls.length;
    await summary.press("Enter");
    await button.press("Enter");
    await confirm.waitFor();
    assert.equal(calls.length, start + 1);
    assert.equal(calls[start].prompt, undefined);
    assert.equal(await confirm.getByRole("button").isDisabled(), true);
    await panel.locator("select").selectOption("2");
    await confirm.waitFor({ state: "detached" });
    await button.press("Enter");
    await confirm.getByRole("checkbox").press("Space");
    await checkAnalysisPanel(panel, "render-" + lang);
    await confirm.getByRole("button").press("Enter");
    await panel.getByRole("alert").waitFor();
    await page.locator("#approve-dispatch:disabled").waitFor();
    assert.equal(calls.length, start + 3);
    assert.equal(calls[start + 2].position, 2);
    assert.equal(calls[start + 2].confirmed, true);
    assert.equal(typeof calls[start + 2].prompt, "string");
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
    await checkAnalysisPanel(panel, "render-overflow-" + lang);
    await summary.press("Enter");
    assert.equal(await page.locator("#approve-dispatch").isDisabled(), true);
    await choices.nth(1).selectOption(models[2].id);
    await page.locator("#approve-dispatch:enabled").waitFor();
    await page.emulateMedia({ colorScheme: "light" });
  }
});
