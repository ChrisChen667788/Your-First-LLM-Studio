import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium, type Page } from "playwright";
import { reviewRounds } from "./fixtures/review-rounds";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";
const base = process.env.BENCHMARK_BROWSER_BASE_URL || "http://localhost:3011";

async function openReport(page: Page, blind: boolean) {
  const detail = reviewRounds(blind);
  const failures: string[] = [];
  page.setDefaultTimeout(11000);
  page.on("pageerror", (e) => failures.push(e.message));
  await page.route("**/api/**", (route) => {
    const r = route.request();
    if (r.method() !== "GET") {
      failures.push(r.method());
      return route.abort();
    }
    return route.fulfill({ json: r.url().includes("?id=") ? detail : { sessions: [] } });
  });
  await page.goto(base + "/benchmarks/upgrade?id=" + detail.session.id);
  return failures;
}

test("blind review queue handles skips, focus, drafts and exact source quotes without requests", async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({
    locale: "en-US",
    colorScheme: "light",
    viewport: { width: 390, height: 860 },
  });
  const failures = await openReport(page, true);
  const queue = page.locator(".review-queue");
  await queue.locator("summary").press("Enter");
  await queue.getByRole("button", { name: "Next page" }).press("Enter");
  assert(
    await queue
      .locator(".review-jump")
      .first()
      .evaluate((x) => x === document.activeElement),
  );
  await queue.getByLabel("Review status").selectOption("skipped");
  await checkAnalysisPanel(queue, "review-queue");
  await queue.locator(".review-jump").press("Enter");
  const selector = queue.locator("..").getByLabel("Choose a pair");
  assert.equal(await selector.inputValue(), "1");
  assert(await selector.evaluate((x) => x === document.activeElement));
  const card = page.locator(".blind-card");
  await checkAnalysisPanel(card, "review-skipped");
  await queue.getByLabel("Prompt or scenario").fill("signed document");
  await queue.getByText("No matching pairs").waitFor();
  await queue.getByRole("button", { name: "Reset filters" }).click();
  await selector.selectOption("0");
  await card.getByLabel("Review language").fill("ja");
  await card.getByLabel("Exact excerpt from the prompt").fill("Incorrect excerpt");
  await card.getByLabel("Check the facts in A").selectOption("pass");
  await card.getByLabel("Check the facts in B").selectOption("pass");
  await card.getByRole("button", { name: "Prefer A" }).click();
  await card
    .getByRole("alert")
    .filter({ hasText: /exact excerpt/ })
    .waitFor();
  await selector.selectOption("2");
  assert.equal(await card.getByLabel("Review language").inputValue(), "");
  await selector.selectOption("0");
  assert.equal(await card.getByLabel("Review language").inputValue(), "ja");
  assert.equal(await card.getByLabel("Exact excerpt from the prompt").inputValue(), "Incorrect excerpt");
  await page.locator(".judge-audit summary").press("Enter");
  await checkAnalysisPanel(page.locator(".judge-audit"), "review-calibration");
  assert.deepEqual(failures, []);
});
test("observed combinations, reversal and incomplete cases stay separate and link to the correct answer", async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({
    locale: "en-US",
    colorScheme: "dark",
    viewport: { width: 320, height: 850 },
  });
  const failures = await openReport(page, false);
  await page.locator("summary").filter({ hasText: "发票" }).first().press("Enter");
  const panel = page.locator(".repeat-panel");
  await panel.locator("summary").press("Enter");
  await panel.getByLabel("Rounds to sample").selectOption("2");
  await checkAnalysisPanel(panel, "repeat-rounds");
  assert.match(await panel.innerText(), /Complete tasks\s+3 \/ 4/);
  await panel.getByLabel("Inspect variation").selectOption("pending");
  assert.match(await panel.innerText(), /Unverified/);
  await panel.getByLabel("Inspect variation").selectOption("reverse");
  assert.match(await panel.innerText(), /Wins both ways/);
  await panel.getByRole("button", { name: "First regression" }).press("Enter");
  const target = page.locator("details[open] > summary").filter({ hasText: /#2 .*Round 2/ });
  await target.waitFor();
  assert(await target.evaluate((n) => n === document.activeElement));
  assert.deepEqual(failures, []);
});
