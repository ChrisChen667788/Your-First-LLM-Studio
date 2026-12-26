import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";

const baseURL = process.env.BENCHMARK_BROWSER_BASE_URL || "http://127.0.0.1:3011";

test("desktop split restores position, cancels unfinished gestures and never saves task text", async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({
    baseURL,
    locale: "en-US",
    viewport: { width: 1440, height: 960 },
    reducedMotion: "reduce",
  });
  await page.route("**/*", (route) =>
    route
      .request()
      .url()
      .startsWith(baseURL + "/")
      ? route.continue()
      : route.abort(),
  );
  await page.goto("/retrieval");
  const grip = page.locator(".ws-handle");
  const field = page.locator("#kb-question");
  const stored = () => page.evaluate(() => localStorage.getItem("studio.dock.v1.retrieval"));
  const val = async () => Number(await grip.getAttribute("aria-valuenow"));
  await grip.waitFor();
  const start = await val();
  await field.fill("draft not sent");
  const rect = (await grip.boundingBox())!;
  const x = rect.x + rect.width / 2,
    y = rect.y + 85;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 60, y, { steps: 4 });
  await page.locator(".ws-rail[data-moving=true]").waitFor();
  assert.equal(await val(), start + 60);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await page.locator(".ws-rail[data-moving=false]").waitFor();
  assert.equal(await val(), start);
  assert.equal(await stored(), null);
  await grip.press("Shift+ArrowLeft");
  assert.equal(await val(), start + 32);
  await grip.press("Enter");
  await page.locator(".ws-sides button").first().click();
  await page.locator(".ws-settings [type=submit]").click();
  await page.locator(".ws-split[data-side=left]").waitFor();
  assert.equal(await field.inputValue(), "draft not sent");
  assert.deepEqual(JSON.parse((await stored())!), { flip: true, width: start + 32 });
  await page.setViewportSize({ width: 390, height: 844 });
  await grip.waitFor({ state: "hidden" });
  assert.equal(await field.inputValue(), "draft not sent");
  await page.setViewportSize({ width: 1440, height: 960 });
  await grip.waitFor();
  assert.equal(await val(), start + 32);
  await page.reload();
  await page.locator(".ws-split[data-side=left][data-split]").waitFor();
  assert.equal(await val(), start + 32);
  await grip.dblclick();
  await page.locator(".ws-split[data-side=right]").waitFor();
  assert.equal(await stored(), null);
});

test("draft palette and settings fold independently without losing edits, and use separate storage", async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({
    baseURL,
    locale: "en-US",
    viewport: { width: 1440, height: 960 },
    reducedMotion: "reduce",
  });
  await page.route("**/*", (route) =>
    route
      .request()
      .url()
      .startsWith(baseURL + "/") && route.request().method() === "GET"
      ? route.continue()
      : route.abort(),
  );
  // Exercise the editable UI with the built-in graph without creating or saving any workflow.
  await page.route("**/api/workflows", async (route) => {
    if (route.request().method() !== "GET") return route.abort();
    const response = await route.fetch();
    const json = await response.json();
    json.graphRegistry.records[0].state = "draft";
    await route.fulfill({ response, json });
  });
  await page.goto("/workflows");
  const split = page.locator('.ws-split[data-layout="draft"]');
  await split.locator(".ws-rail").first().waitFor();
  const palette = split.locator('.ws-rail[data-slot="palette"]');
  const panel = split.locator('.ws-rail[data-slot="panel"]');
  const name = split.locator(".flow-settings input").first();
  const field = await name.elementHandle();
  await name.fill("Unsaved node label");
  const stored = () => page.evaluate(() => localStorage.getItem("studio.dock.v1.draft"));
  const apply = () => split.locator('.ws-actions [type="submit"]').click();
  await palette.locator(".ws-handle").press("Shift+ArrowRight");
  assert.equal(JSON.parse((await stored())!).paletteWidth, 200);
  await panel.locator(".ws-handle").press("Enter");
  await split.locator('[data-preset="details"]').click();
  await page.keyboard.press("Escape");
  assert.equal(JSON.parse((await stored())!).paletteWidth, 200);
  await panel.locator(".ws-handle").press("Enter");
  await split.locator(".ws-sides button").first().click();
  await split.locator('[data-preset="editor"]').click();
  await apply();
  await split.locator(".flow-settings").waitFor({ state: "hidden" });
  await split.locator(".flow-palette").waitFor({ state: "hidden" });
  await page.waitForFunction(() => document.activeElement?.classList.contains("ws-fold"));
  assert.equal(await split.getAttribute("data-side"), "left");
  assert.deepEqual(JSON.parse((await stored())!), {
    flip: true,
    folded: true,
    width: null,
    paletteWidth: 200,
    paletteFolded: true,
  });
  assert.equal(await page.evaluate(() => localStorage.getItem("studio.dock.v1.workflow")), null);
  await page.setViewportSize({ width: 390, height: 844 });
  await name.waitFor();
  assert.equal(await name.inputValue(), "Unsaved node label");
  assert.equal(await page.locator(".flow-palette").isVisible(), true);
  await page.setViewportSize({ width: 1440, height: 960 });
  await panel.locator(".ws-fold").press("Enter");
  await name.waitFor();
  assert.equal(await name.evaluate((node, original) => node === original, field), true);
  assert.equal(await name.inputValue(), "Unsaved node label");
  assert.equal(await split.locator(".flow-palette").isVisible(), false);
  await page.reload();
  await palette.locator('.ws-fold[aria-expanded="false"]').waitFor();
  await palette.locator(".ws-fold").press("Enter");
  assert.equal(await palette.locator(".ws-handle").getAttribute("aria-valuenow"), "200");
  await palette.locator(".ws-handle").press("ArrowRight");
  assert.equal(await palette.locator(".ws-handle").getAttribute("aria-valuenow"), "192");
});

test("test-search links reveal a folded editor and focus the question, including on direct navigation", async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ baseURL, locale: "en-US", viewport: { width: 1440, height: 960 } });
  await page.route("**/*", (route) =>
    route
      .request()
      .url()
      .startsWith(baseURL + "/")
      ? route.continue()
      : route.abort(),
  );
  await page.goto("/retrieval");
  const fold = page.locator(".ws-fold");
  const field = page.locator("#kb-question");
  await field.fill("Unsubmitted query");
  await fold.press("Space");
  await field.waitFor({ state: "hidden" });
  await page.locator(".kb-jump").press("Enter");
  await page.waitForFunction(() => document.activeElement?.id === "kb-question");
  assert.equal(await field.inputValue(), "Unsubmitted query");
  await fold.press("Space");
  await field.waitFor({ state: "hidden" });
  await page.reload();
  await page.locator('.ws-split[data-split] .ws-fold[aria-expanded="true"]').waitFor();
  assert.equal(await field.isVisible(), true);
});
