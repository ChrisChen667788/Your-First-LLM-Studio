import assert from "node:assert/strict";
import test from "node:test";
import { chromium, webkit } from "playwright";
import { openSession } from "./fixtures/triage-session";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

// An exercise on a single, synthetic input. Browser speed is not a measure of
// a user's registration time, and this is not evidence of a return visit.
test(
  "9.289 · alternate logging order on the same four checks with no source data transmitted",
  { timeout: 120000 },
  async (t) => {
    const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
    t.after(() => browser.close());
    const page = await browser.newPage({
      locale: "en",
      viewport: { width: 320, height: 920 },
      serviceWorkers: "block",
      reducedMotion: "reduce",
    });
    page.setDefaultTimeout(8000);
    const marker = "RV_F4242";
    const outgoing: string[] = [];
    page.on("request", (r) => {
      if ([r.url(), r.postData() ?? "", ...Object.values(r.headers())].some((v) => v.includes(marker)))
        outgoing.push(r.method());
    });
    const errors = await openSession(page, "en");
    const g = (s: string) => page.locator("[data-" + s + "]:visible");
    const enter = (s: string) => g(s).press("Enter");
    const space = (s: string) => g(s).press("Space");
    for (const key of [
      "cross-open=direct",
      "cross-demo",
      "cross-lock",
      "cross-compare",
      "cross-follow",
      "use-open=example",
      'use-page="0"',
    ])
      await enter(key);
    await g("review-open").first().press("Enter");
    const body = (date: string) => [marker + " 0012", "Quantity 12", "Unit kg", "Due " + date].join("\n\n");
    async function append(date: string, kind: string) {
      await enter("rv-add");
      await g("rv-kind").selectOption(kind);
      await g("rv-order").selectOption("known");
      await g("rv-text").fill(body(date));
      await enter("rv-confirm");
      await g("rv-input").waitFor({ state: "hidden" });
    }
    await append("2026-12-04", "draft");
    for (let i = 0; i < 4; i++) await g('rv-reason="' + i + '"').selectOption("checked");
    await append("2026-12-05", "sent");
    await g("rv-carry").waitFor();
    const target = g("revision-cost");
    await target.locator(":scope > summary").press("Enter");
    const expected = ["same", "same", "same", "changed"];
    const results = [];
    for (const first of ["manual", "assisted"]) {
      const reference = g("cost-mark=reference");
      await reference.first().waitFor();
      assert.equal(await reference.count(), 4);
      for (const [i, mark] of expected.entries()) await reference.nth(i).selectOption(mark);
      if (first === "assisted") await space("cost-replace");
      for (const mode of [first, first === "manual" ? "assisted" : "manual"]) {
        await enter("cost-start=" + mode);
        const fields = g("cost-mark=entry");
        await fields.first().waitFor();
        await enter("cost-pause");
        assert.equal(await fields.first().isDisabled(), true);
        await enter("cost-pause");
        if (mode === "assisted") {
          await enter("cost-fill");
          assert.deepEqual(await fields.evaluateAll((xs) => xs.map((x) => (x as HTMLSelectElement).value)), [
            "same",
            "same",
            "same",
            "",
          ]);
          await fields.nth(3).selectOption("changed");
        } else {
          for (const [i, mark] of expected.entries()) await fields.nth(i).selectOption(mark);
        }
        await space("cost-files");
        await space("cost-present");
        if (mode !== first) await space("cost-practice");
        await enter("cost-finish");
        await g("cost-result").waitFor();
        if (mode === first)
          assert.equal(await g("cost-result").getAttribute("data-cost-saved-actions"), null);
      }
      assert.equal(await g("cost-result").getAttribute("data-cost-saved-actions"), "2");
      const observations = await target.locator("article").allInnerTexts();
      assert.equal(observations.length, 2);
      assert.match(observations[0], /Actions\s*·\s*5/);
      assert.match(observations[1], /Actions\s*·\s*3/);
      for (const row of observations) assert.match(row, /0 \/ 0 \/ 0/);
      results.push({ first, observations });
    }
    t.diagnostic(JSON.stringify({ source: "synthetic", results }));
    await g("cost-charge").selectOption("assisted");
    await g("cost-week").locator(":scope > summary").press("Enter");
    await checkAnalysisPanel(target, "revision-effort");
    await enter("rv-back");
    await g("review-open").first().waitFor();
    assert.equal(await page.getByText(marker, { exact: false }).count(), 0);
    assert.equal(
      await page.evaluate(
        (m) => [localStorage, sessionStorage].some((s) => JSON.stringify(s).includes(m)),
        marker,
      ),
      false,
    );
    assert.deepEqual(outgoing, []);
    assert.deepEqual(errors, []);
  },
);
