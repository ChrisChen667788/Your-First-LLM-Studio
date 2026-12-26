import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";

const baseURL = process.env.BENCHMARK_BROWSER_BASE_URL || "http://127.0.0.1:3011";

test("live language switches preserve the query and update both copy and accessible names", async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ baseURL, locale: "zh-CN", viewport: { width: 1440, height: 900 } });
  await page.goto("/retrieval");
  const query = page.locator("#kb-question");
  const draft = "草稿 • テスト • 내 질문";
  await query.fill(draft);
  for (const [locale, title, prompt] of [
    ["zh-TW", "知識庫", "檢索問題"],
    ["ko", "지식 베이스", "검색 질문"],
    ["ja", "ナレッジベース", "検索クエリ"],
    ["en", "Knowledge base", "Question"],
    ["zh-CN", "知识库", "检索问题"],
  ]) {
    await page.locator(".desk-language select").first().selectOption(locale);
    await page.locator('html[lang="' + locale + '"]').waitFor();
    await page.locator("main").getByText(title, { exact: true }).first().waitFor();
    assert.equal(await query.getAttribute("aria-label"), prompt);
    assert.equal(await query.inputValue(), draft);
  }
});

test("compact rows keep model details, keyboard focus and filters, with separate preferences per view", async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ baseURL, locale: "en-US", viewport: { width: 1440, height: 950 } });
  await page.goto("/models");
  const button = page.getByRole("button", { name: "Compact rows", exact: true });
  const row = page.locator(".mw-record .mw-model-row").first();
  const search = page.locator(".mw-search-box input");
  const identity = row.locator(".mw-identity");
  await identity.waitFor();
  await search.fill((await identity.locator("strong").innerText()).slice(0, 5));
  await identity.press("Enter");
  const height = await row.evaluate(element => element.clientHeight);
  await button.press("Space");
  await page.locator('.row-density[aria-pressed="true"]').waitFor();
  assert.ok(await button.evaluate(el => document.activeElement === el));
  assert.ok(await row.evaluate(element => element.clientHeight) < height);
  assert.ok(await search.inputValue());
  assert.equal(await identity.getAttribute("aria-expanded"), "true");
  await page.reload();
  await page.locator('.row-density[aria-pressed="true"]').waitFor();
  await page.goto("/experiments");
  await button.waitFor();
  assert.equal(await button.getAttribute("aria-pressed"), "false");
});

test("two tabs reach the layout shortcut, and the settings sheet cycles and returns keyboard focus", async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ baseURL, locale: "en-US", viewport: { width: 1440, height: 950 } });
  await page.goto("/workflows");
  const shortcut = page.locator(".desk-skip-layout");
  await shortcut.waitFor();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  assert.ok(await shortcut.evaluate(el => document.activeElement === el));
  await page.keyboard.press("Enter");
  const handle = page.locator('.ws-rail[data-slot="panel"] .ws-handle');
  assert.ok(await handle.evaluate(el => document.activeElement === el));
  await page.keyboard.press("Enter");
  const close = page.locator(".ws-heading button");
  await close.waitFor();
  await page.keyboard.press("Shift+Tab");
  assert.ok(await page.locator(".ws-settings [type=submit]").evaluate(el => document.activeElement === el));
  await page.keyboard.press("Tab");
  assert.ok(await close.evaluate(el => document.activeElement === el));
  await page.keyboard.press("Escape");
  await page.locator(".ws-settings").waitFor({ state: "hidden" });
  assert.ok(await handle.evaluate(el => document.activeElement === el));
  await page.setViewportSize({width:390,height:844});
  await shortcut.waitFor({state:"hidden"});
});
