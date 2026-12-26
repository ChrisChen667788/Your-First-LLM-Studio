import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { chromium } from "playwright";

const baseURL = process.env.BENCHMARK_BROWSER_BASE_URL ?? "http://127.0.0.1:3011";

async function studio(t: TestContext) {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({
    baseURL,
    locale: "en-US",
    reducedMotion: "reduce",
    viewport: { width: 1366, height: 800 },
  });
  await page.route("**/*", (r) =>
    new URL(r.request().url()).origin === new URL(baseURL).origin ? r.continue() : r.abort(),
  );
  await page.goto("/");
  await page.locator('html[lang="en"] .desk-header').waitFor();
  return page;
}

test("Escape rolls back a live resize without persisting the preview width", async (t) => {
  const page = await studio(t);
  const grip = page.locator(".rail-grip");
  await grip.press("Enter");
  await grip.press("Shift+ArrowRight");
  assert.equal(await grip.getAttribute("aria-valuenow"), "250");
  const rect = await grip.boundingBox();
  assert.ok(rect);
  const x = rect.x + rect.width / 2;
  await page.mouse.move(x, 260);
  await page.mouse.down();
  await page.mouse.move(x + 24, 260, { steps: 4 });
  await page.locator('.rail-grip[aria-valuenow="274"]').waitFor();
  await page.keyboard.press("Control+k");
  assert.equal(await page.locator(".quick-switch").isVisible(), false);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  assert.equal(await grip.getAttribute("aria-valuenow"), "250");
  assert.equal(await page.evaluate(() => localStorage.getItem("studio.sidebar.width")), "250");
  assert.ok(await grip.evaluate((node) => node === document.activeElement));
});

test("quick switch clears in place and announces a delayed keyboard navigation", async (t) => {
  const page = await studio(t);
  await page.locator(".jump-key").click();
  const search = page.getByRole("combobox", { name: "Go to page" });
  await search.fill("no-such-destination");
  await page.getByRole("button", { name: "Clear search" }).click();
  assert.equal(await search.inputValue(), "");
  assert.ok(await search.evaluate((node) => node === document.activeElement));
  await search.fill("ＲＡＧ");
  assert.equal(await page.locator("#jump-0").getAttribute("href"), "/retrieval");
  // Confirming an IME candidate must not activate the highlighted destination.
  await search.dispatchEvent("keydown", { key: "Enter", isComposing: true });
  assert.ok(await search.isVisible());

  let release!: () => void;
  const response = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/retrieval?*", async (route) => {
    if (route.request().resourceType() === "fetch") await response;
    await route.continue();
  });
  try {
    await search.press("Enter");
    const status = page.locator(".desk-header[data-loading] [role=status]");
    await status.waitFor({ state: "attached" });
    assert.equal(await status.textContent(), "Opening Retrieval");
    assert.equal(
      await page.locator(".desk-header").evaluate((node) => getComputedStyle(node, "::after").animationName),
      "none",
    );
  } finally {
    release();
  }
  await page.waitForURL("**/retrieval");
  await page.locator(".desk-header[data-loading]").waitFor({ state: "detached" });
  assert.equal(await page.locator(".desk-header [role=status]").textContent(), "");
});
