import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { chromium, type Page } from "playwright";
import { destinations } from "@/components/layout/workspace-routes";

const baseURL = process.env.BENCHMARK_BROWSER_BASE_URL || "http://127.0.0.1:3011";

async function workspace(t: TestContext, width = 1366) {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({
    baseURL,
    locale: "en-US",
    viewport: { width, height: 844 },
    reducedMotion: "reduce",
  });
  page.setDefaultTimeout(10000);
  await page.route("**/*", (route) => {
    const { origin } = new URL(route.request().url());
    return origin === new URL(baseURL).origin ? route.continue() : route.abort();
  });
  return page;
}

async function visit(page: Page, path: string) {
  const response = await page.goto(path, { waitUntil: "domcontentloaded" });
  assert.equal(response?.status(), 200, path);
  await page.waitForSelector('html[lang="en"] .desk-header');
}

test("keyboard navigation, saved preferences and example switching work without a model", async (t) => {
  const page = await workspace(t);
  await visit(page, "/");
  await page.getByRole("button", { name: "Debugging" }).click();
  assert.match(await page.locator(".sample-outcome").innerText(), /162 ms/);
  await page.getByText("Original prompt", { exact: true }).click();
  assert.match(await page.locator(".sample footer pre").innerText(), /mean\(xs\)/);
  await page.locator(".fold-rail").click();
  const themes = page.getByRole("group", { name: "Change theme" });
  await themes.getByRole("button", { name: "Dark" }).click();
  assert.equal(await themes.getByRole("button", { name: "Dark" }).getAttribute("aria-pressed"), "true");
  await page.reload();
  await page.waitForSelector('html[data-appearance="dark"] .desk[data-compact="true"]');
  const icons = page.locator(".desk-rail a[aria-label]");
  await icons.first().focus();
  await page.keyboard.press("Tab");
  const caption = page.locator(".rail-caption");
  await caption.waitFor();
  assert.equal(await caption.innerText(), await icons.nth(1).getAttribute("aria-label"));
  await page.keyboard.press("Escape");
  await caption.waitFor({ state: "hidden" });
  assert.ok(await icons.nth(1).evaluate((node) => node === document.activeElement));
  await page.keyboard.press("Control+k");
  const input = page.getByRole("combobox", { name: "Go to page" });
  await input.fill("impossible-destination");
  assert.equal(await page.locator("#quick-options").getByRole("option").count(), 0);
  await input.press("Escape");
  await page.waitForSelector(".quick-switch", { state: "hidden" });
  await page.keyboard.press("Meta+k");
  await input.fill("评测");
  await input.press("ArrowDown");
  assert.equal(await input.inputValue(), "评测");
  assert.equal(await input.getAttribute("aria-activedescendant"), "jump-1");
  await input.fill("RAG");
  await input.press("Enter");
  await page.waitForURL("**/retrieval");
  await page.locator(".desk-language select").first().selectOption("ja");
  await page.reload();
  await page.waitForSelector('html[lang="ja"]');
  assert.equal(
    await page.locator('.desk-rail a[aria-current="page"]').getAttribute("aria-label"),
    "ナレッジベース",
  );
});

test("mobile drawer traps navigation, closes on escape, and can open a destination", async (t) => {
  const page = await workspace(t, 390);
  await visit(page, "/");
  const trigger = page.locator(".show-drawer");
  await trigger.click();
  await page.locator(".mobile-nav[open]").waitFor();
  await page.keyboard.press("Escape");
  assert.ok(await trigger.evaluate((node) => document.activeElement === node));
  await trigger.click();
  await page.locator('.mobile-nav a[href="/release"]').click();
  await page.waitForURL("**/release");
  assert.equal(await page.locator(".mobile-nav").isVisible(), false);
});

test("draft survives switching retrieval methods, filters reset, and canvas zoom is reversible", async (t) => {
  const page = await workspace(t);
  await visit(page, "/retrieval");
  await page.getByRole("button", { name: "Paste text" }).click();
  const text = page.getByLabel("Document text");
  await text.fill("Unsaved draft");
  await page.getByRole("button", { name: "Import files" }).click();
  assert.equal(await text.isVisible(), false);
  await page.getByRole("button", { name: "Paste text" }).click();
  assert.equal(await text.inputValue(), "Unsaved draft");
  const reset = page.getByRole("button", { name: "Reset", exact: true });
  page.once("dialog", (d) => d.dismiss());
  await reset.click();
  assert.equal(await text.inputValue(), "Unsaved draft");
  page.once("dialog", (d) => d.accept());
  await reset.click();
  assert.equal(await text.inputValue(), "");
  await visit(page, "/experiments");
  await page.locator(".history-search input").fill("unlikely result 123");
  await page.locator(".history-search button").click();
  assert.equal(await page.locator(".history-search input").inputValue(), "");
  await visit(page, "/admin");
  await page.locator("button[aria-controls=request-filters]").click();
  await page.locator("#request-filters select").first().waitFor();
  await page.locator(".panel-switch button").nth(1).click();
  assert.equal(await page.locator(".monitor-group:visible").count(), 1);
  await visit(page, "/workflows");
  await page.getByRole("button", { name: "Fit", exact: true }).click();
  const canvas = page.locator("[data-workflow-canvas]");
  assert.ok(await canvas.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  await page.getByRole("button", { name: "Zoom in" }).click();
  await page.locator('[title="Reset to 100%"]').click();
  assert.equal(await page.locator('[title="Reset to 100%"]').innerText(), "100%");
  await page.getByLabel("Locate node").selectOption({ index: 1 });
  assert.equal(await canvas.locator("button").nth(1).getAttribute("aria-pressed"), "true");
  const nodes = canvas.locator("button[data-node-kind]");
  await nodes.nth(1).press("ArrowRight");
  assert.equal(await nodes.nth(2).getAttribute("aria-pressed"), "true");
  assert.ok(await nodes.nth(2).evaluate((node) => document.activeElement === node));
  await page.keyboard.press("ArrowLeft");
  assert.equal(await nodes.nth(1).getAttribute("aria-pressed"), "true");
});

test("all workspace destinations fit a narrow viewport", async (t) => {
  const page = await workspace(t, 390);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  for (const { path } of destinations) {
    await visit(page, path);
    await page.waitForLoadState("networkidle", { timeout: 2500 }).catch(() => {});
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(width <= 390, path + " extends to " + width + "px");
  }
  assert.deepEqual(errors, []);
});

test("returning users get their own history first, with a retry on read failure", async (t) => {
  const page = await workspace(t, 390);
  let reads = 0;
  const id = "bc3b2222-409c-4147-9113-0dc61ee540a0";
  await page.route("**/api/benchmarks/upgrade*", (route) => {
    assert.equal(route.request().method(), "GET");
    const query = new URL(route.request().url()).searchParams;
    assert.equal(query.get("view"), "history");
    assert.equal(query.get("metadata"), "1");
    assert.equal(query.get("limit"), "5");
    if (++reads === 1) return route.fulfill({ status: 503, json: {} });
    return route.fulfill({
      json: { sessions: [{ label: "My saved tasks", id: reads === 2 ? "a/b" : id, createdAt: "2026-01-20T10:20:00Z" }] },
    });
  });
  await visit(page, "/");
  const panel = page.locator("[data-overview-history]");
  const retry = panel.getByRole("button", { name: "Retry" });
  await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/benchmarks/upgrade?") && r.status() === 200),
    retry.click(),
  ]);
  await panel.getByRole("alert").waitFor();
  const link = page.getByRole("link", { name: /My saved tasks/ });
  assert.equal(await link.count(), 0);
  await retry.press("Enter");
  await link.waitFor();
  assert.equal(reads, 3);
  assert.equal(await link.getAttribute("href"), "/benchmarks/upgrade?id=" + id);
  assert.ok((await link.boundingBox())!.y < 500);
  assert.equal(await page.locator(".sample").isVisible(), false);
  await page.locator(".overview-replay > summary").click();
  assert.equal(await page.locator(".sample").isVisible(), true);
});

test("navigation width responds to drag and keys, persists and resets", async (t) => {
  const page = await workspace(t);
  await visit(page, "/");
  const grip = page.getByRole("separator", { name: /Resize sidebar/ });
  await grip.press("End");
  assert.equal(await grip.getAttribute("aria-valuenow"), "298");
  await grip.press("Enter");
  const rect = await grip.boundingBox();
  assert.ok(rect);
  const x = rect.x + rect.width / 2;
  await page.mouse.move(x, 200);
  await page.mouse.down();
  await page.mouse.move(x + 38, 200, { steps: 5 });
  await page.mouse.up();
  assert.equal(await grip.getAttribute("aria-valuenow"), "256");
  await page.reload();
  await page.locator('.rail-grip[aria-valuenow="256"]').waitFor();
  await grip.dblclick();
  assert.equal(await grip.getAttribute("aria-valuenow"), "218");
});

test("the quick switcher remembers destinations without keeping query strings", async (t) => {
  const page = await workspace(t);
  await visit(page, "/retrieval?query=private-text");
  await page.locator('.desk-rail a[href="/release"]').click();
  await page.waitForURL("**/release");
  await page.locator('.desk-rail a[href="/release"][aria-current="page"]').waitFor();
  await page.keyboard.press("Control+k");
  const first = page.locator("#quick-options").getByRole("option").first();
  await first.waitFor();
  assert.equal(await first.getAttribute("href"), "/retrieval");
  assert.match(await first.innerText(), /Recent/i);
  assert.doesNotMatch(await page.locator("#quick-options").innerHTML(), /private-text/);
  await page.keyboard.press("Enter");
  await page.waitForURL("**/retrieval");
});

test("catalog separates downloads from runnable model weights", async (t) => {
  const page = await workspace(t);
  const candidates = ["code", "dataset", "weights"].map((kind) => ({
    id: kind,
    label: kind + " entry",
    artifactKind: kind,
    source: "github",
    repoId: "example/" + kind,
    installSupport: "best-effort",
    parameterScale: "12B",
    quantizationLabel: "Q4_TEST",
    recommendedContextWindow: 4096,
    summary: "Catalog entry",
    tags: [],
    recommendation: "recommended",
    recommendationReason: "Model fits",
    preflight: { status: "risky", checks: [], requiredDiskBytes: 1024, availableDiskBytes: 4096 },
  }));
  await page.route("**/api/models/discovery", (route) =>
    route.fulfill({
      json: {
        summary: {
          hardware: { platform: "test", arch: "x64", cpuCount: 4 },
          candidates,
          jobs: [],
          query: "mlx",
        },
      },
    }),
  );
  await visit(page, "/models");
  await page.getByText("Find and install", { exact: true }).first().click();
  const cards = page.locator("article.mw-result");
  await cards.nth(2).waitFor();
  for (const [i, kind] of ["code", "dataset"].entries()) {
    const card = cards.nth(i);
    await card.locator("summary").first().click();
    assert.match(await card.innerText(), new RegExp("Download " + kind));
    assert.doesNotMatch(await card.innerText(), /Q4_TEST|Model fits|12B|Best-effort install/);
  }
  await page.getByLabel("Model weights only").check();
  assert.equal(await cards.count(), 1);
  assert.match(await cards.first().innerText(), /Q4_TEST/);
});
