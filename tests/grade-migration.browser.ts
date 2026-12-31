import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { chromium, webkit } from "playwright";
import { APP_LOCALES } from "@/lib/i18n";
import { evaluatePersonalJson } from "@/lib/agent/benchmark-personal-json";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";
import { retestFixture } from "./fixtures/retest-history";

const base = process.env.BENCHMARK_BROWSER_BASE_URL ?? "http://127.0.0.1:3011";

test("9.75–79 · read-only regrading of an archived comparison in five locales", async t => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const { session, log: evaluation } = retestFixture(4, false, 2).prior;
  for (const [side, group] of evaluation.results.entries()) {
    for (const [i, sample] of group.samples.entries()) {
      const task = evaluation.personalCaseSnapshot![Math.floor(i / 2)];
      Object.assign(sample, evaluatePersonalJson('{"n":42}', task.jsonRule!, task.itemId));
      sample.outputText = side && i === 1 ? '{"n":42.00000000000000001}' : '{"n":42}';
      if (i !== 4) sample.evaluation!.evaluatorVersion = "1.1";
      if (side && i === 5) sample.finishReason = "length";
    }
  }
  const headings = new Set<string>();
  for (const locale of APP_LOCALES) {
    const page = await browser.newPage({
      locale, viewport: { width: 320, height: 940 }, reducedMotion: "reduce",
      colorScheme: locale === "en" || locale === "ko" ? "dark" : "light", serviceWorkers: "block",
    });
    const unexpected: string[] = [];
    page.setDefaultTimeout(15000);
    page.on("pageerror", e => unexpected.push(e.message));
    await page.addInitScript(tag => localStorage.setItem("agent-ui-locale", tag), locale);
    await page.route("**/*", route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== new URL(base).origin || req.method() !== "GET" || /case-|item-|42\.00000/.test(url.search)) {
        unexpected.push(req.method());
        return route.abort();
      }
      if (url.pathname.startsWith("/api/")) {
        const detail = url.pathname.endsWith("/upgrade") && url.searchParams.get("id") === session.id;
        return route.fulfill({ json: detail
          ? { session, evaluation, pilot: null, progress: null }
          : { sessions: [], targets: [], promptSets: [], regressions: [], variants: {}, destinations: {} } });
      }
      return route.continue();
    });
    await page.goto(base + "/benchmarks/upgrade?id=" + session.id);
    await page.waitForFunction(tag => document.documentElement.lang === tag, locale);
    const pane = page.locator("[data-grade-impact]");
    const title = pane.locator(":scope > summary");
    const press = (id: string) => pane.locator("[data-" + id + "]").press("Enter");
    const expand = pane.locator("[data-grade-values] > summary");
    const filter = pane.locator("select");
    headings.add(await title.innerText());
    await title.press("Enter");
    await expand.waitFor();
    assert.equal(await pane.locator("[data-grade-prev]").isDisabled(), true);
    assert.match(await pane.getByRole("status").innerText(), /1\s*\/\s*8/);
    assert.doesNotMatch(await pane.innerText(), /42\.00000/);
    await expand.press("Enter");
    assert.match(await pane.innerText(), /42\.00000000000000001/);
    await checkAnalysisPanel(pane, "regrade-" + locale);
    await press("grade-next");
    assert.doesNotMatch(await pane.innerText(), /42\.00000/);
    await press("grade-prev");
    assert.equal(await pane.locator("[data-grade-values][open]").count(), 0);
    await filter.selectOption("pending");
    await pane.locator("[data-grade-side=answer]").waitFor();
    assert.equal(await pane.locator("[data-grade-next]").isDisabled(), true);
    await filter.selectOption("fieldsOnly");
    assert.equal(await pane.locator("[data-grade-row]").count(), 0);
    await filter.selectOption("shift");
    await expand.waitFor();
    await press("review-preview");
    const preview = await pane.locator("[data-review-json]").innerText();
    assert.doesNotMatch(preview, /42|case-|item-|key-|题目|source-|发票|Invoices/);
    const saved = JSON.parse(preview);
    assert.equal(saved.shifts, 1);
    assert.equal(saved.candidate.gaps.answer, 1);
    assert.equal(saved.candidate.current, 1);
    if (locale === "en") {
      const downloading = page.waitForEvent("download");
      await press("review-download");
      const file = await downloading;
      assert.equal(file.suggestedFilename(), "grade-impact-counts.json");
      assert.deepEqual(JSON.parse(await readFile(await file.path(), "utf-8")), saved);
      await file.delete();
    }
    await expand.press("Enter");
    await title.press("Enter");
    await filter.waitFor({ state: "detached" });
    await title.press("Enter");
    assert.equal(await filter.inputValue(), "all");
    assert.equal(await pane.locator("[data-grade-values][open]").count(), 0);
    await filter.selectOption("flipped");
    await press("grade-jump");
    await page.locator("details.answer-line[open] > summary:focus").waitFor();
    assert.deepEqual(unexpected, []);
    await page.close();
  }
  assert.equal(headings.size, APP_LOCALES.length);
});
