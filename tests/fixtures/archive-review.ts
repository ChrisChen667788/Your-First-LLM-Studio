import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import type { Browser, Locator } from "playwright";
import type { AppLocale } from "@/lib/i18n";
import type { retestFixture } from "./retest-history";

export async function openReview(
  browser: Browser,
  record: ReturnType<typeof retestFixture>["prior"],
  locale: AppLocale,
  width: number,
) {
  const { session, log: evaluation } = record;
  const page = await browser.newPage({
    locale,
    viewport: { width, height: process.env.ANALYSIS_UI_SCREENSHOTS ? 2900 : 930 },
    colorScheme: width < 500 ? "dark" : "light",
    reducedMotion: "reduce",
  });
  const unexpected: string[] = [];
  page.setDefaultTimeout(20000);
  page.on("pageerror", (e) => unexpected.push(e.message));
  await page.route("**/api/**", (route) => {
    const request = route.request();
    if (request.method() !== "GET" || /case-|private|secret/.test(decodeURIComponent(request.url())))
      unexpected.push(request.method());
    return route.fulfill({
      json:
        new URL(request.url()).searchParams.get("id") === session.id
          ? { session, evaluation, pilot: null, progress: null }
          : { sessions: [] },
    });
  });
  const base = process.env.BENCHMARK_BROWSER_BASE_URL || "http://localhost:3011";
  await page.goto(base + "/benchmarks/upgrade?id=" + session.id);
  await page.waitForFunction((l) => document.documentElement.lang === l, locale);
  await page.locator("summary").filter({ hasText: /发票/ }).first().click();
  const pane = page.locator("[data-archive-review]").first();
  await pane.locator(":scope > summary").press("Enter");
  await pane.locator("[data-delivery-review]").waitFor();
  return {
    page,
    pane,
    async close() {
      await page.close();
      assert.deepEqual(unexpected, []);
    },
  };
}

export async function previewAndSave(view: Locator) {
  await view.locator("[data-review-preview]").press("Enter");
  const preview = await view.locator("[data-review-json]").textContent();
  const [file] = await Promise.all([
    view.page().waitForEvent("download"),
    view.locator("[data-review-download]").press("Enter"),
  ]);
  const exported = await readFile(await file.path(), "utf8");
  assert.equal(exported, preview);
  assert.doesNotMatch(exported, /secret|private|case-|source-|发票|题目|outputText|variantKey|requestedModel/);
  await view.locator("[data-review-preview]").press("Enter");
  return JSON.parse(exported);
}

export async function jumpToAnswer(view: Locator) {
  const jump = view.locator("[data-review-jump]").last();
  const number = (await jump.innerText()).match(/#(\d+)/)?.[1];
  assert.ok(number);
  await jump.press("Enter");
  const focused = view.page().locator(".answer-line[open] > summary:focus");
  await focused.waitFor();
  assert.match(await focused.innerText(), new RegExp("#" + number + "\\b"));
}
