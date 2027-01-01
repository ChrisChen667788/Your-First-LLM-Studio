import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium, webkit } from "playwright";
import { batchWords } from "@/features/agent/batch-copy";
import { openSession } from "./fixtures/triage-session";
import { whole, answerSheet } from "./fixtures/whole-delivery";

// Paired, counterbalanced navigation exercise. Both methods use the same audited report.
// Measure keyboard location and preview actions only. No manual judgements, human time or real deliveries.
const correct = answerSheet("a").split("\n");
const trials = [
  {
    sample: "offset",
    candidate: answerSheet("b"),
    truth: ["b/missing/0014", "b/repeated/0013"],
    order: ["all", "problems"],
  },
  {
    sample: "shuffled",
    candidate: [0, 3, 1, 4, 2, 5, 6, 7].map((i) => correct[i]).join("\n"),
    truth: [],
    order: ["problems", "all"],
  },
] as const;

test("9.309 · 48 · scripted location effort on the same report, all rows vs exceptions", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const c = batchWords("en");
  for (const trial of trials) {
    const page = await browser.newPage({
      locale: "en",
      viewport: { width: 420, height: 840 },
      serviceWorkers: "block",
      reducedMotion: "reduce",
    });
    page.setDefaultTimeout(12000);
    const errors = await openSession(page, "en");
    const w = whole(page);
    await w.demo();
    await w.confirmed();
    await w.source();
    for (const k of ["a", "b"] as const) {
      await w.get("batch-answer=" + k).fill(k === "a" ? answerSheet(k) : trial.candidate);
      const side = w.get("batch-side=" + k);
      await side.locator("[data-bt-finish]").selectOption("complete");
      await side.locator("[data-bt-linked]").press("Space");
      await side.locator("[data-bt-all]").press("Space");
      await w.value("batch-timing=" + k, "same");
      await w.space("batch-linked=" + k);
    }
    await w.space("batch-equal");
    await w.enter("batch-compare");
    await w.get("batch-result").waitFor();
    assert.equal(await w.get("batch-covered=a").innerText(), "4 / 4");
    assert.equal(await w.get("batch-covered=b").innerText(), trial.truth.length ? "3 / 4" : "4 / 4");
    assert.equal(await w.get("batch-plan").inputValue(), "offline");
    const plannedRetries = Number((await w.get("batch-requests").innerText()).split("·").at(-1)?.trim());
    assert.equal(plannedRetries, 0);
    let posts = 0;
    page.on("request", (r) => {
      if (r.method() === "POST") posts++;
    });
    for (const method of trial.order) {
      const found: string[] = [];
      let actions = 0,
        undecided = 0;
      const before = posts;
      const started = await page.evaluate(() => performance.now());
      await w.enter("batch-problems");
      actions++;
      await page.locator("[data-batch-issues]:focus").waitFor();
      assert.equal(await w.get("batch-filter").inputValue(), "problems");
      if (method === "all") {
        await w.value("batch-filter", "all");
        actions++;
      }
      const rows = w.get("batch-fix");
      const inspected = await rows.count();
      for (let i = 0; i < inspected; i++) {
        const action = rows.nth(i);
        const side = (await action.getAttribute("data-batch-fix"))?.split("-")[0];
        const item = action.locator("..");
        const state = await item.locator("b").innerText();
        const label = await item.locator("bdi").innerText();
        const key = label.split(" · ")[1];
        await action.press("Enter");
        actions++;
        assert.equal(await w.get("batch-local").locator("bdi").innerText(), label);
        if (state === c.pending || state === c.ambiguous) undecided++;
        else if (state !== c.covered)
          found.push(
            [side, state === c.missing ? "missing" : state === c.repeated ? "repeated" : state, key].join(
              "/",
            ),
          );
      }
      await w.enter("batch-return");
      actions++;
      await page.locator("[data-batch-problems]:focus").waitFor();
      const driverMs = Math.round((await page.evaluate(() => performance.now())) - started);
      const unmatched: string[] = [...trial.truth];
      let falseAlarms = 0;
      for (const id of found) {
        const index = unmatched.indexOf(id);
        if (index < 0) falseAlarms++;
        else unmatched.splice(index, 1);
      }
      const metrics = { missed: unmatched.length, falseAlarms, undecided, posts: posts - before };
      t.diagnostic(
        JSON.stringify({
          source: "synthetic-navigation",
          sample: trial.sample,
          method,
          inspected,
          actions,
          driverMs,
          plannedRetries,
          ...metrics,
        }),
      );
      assert.deepEqual(metrics, { missed: 0, falseAlarms: 0, undecided: 0, posts: 0 });
      assert.equal(inspected, method === "all" ? 8 + trial.truth.length / 2 : trial.truth.length);
    }
    assert.deepEqual([...w.send, ...errors], []);
    await page.close();
  }
});
