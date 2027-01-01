import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium, webkit } from "playwright";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";
import { openSession } from "./fixtures/triage-session";
import { whole } from "./fixtures/whole-delivery";

test("9.336–337 · lock criteria, reassign a wrong-side citation and withhold a reversed rating offline", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const page = await browser.newPage({
    locale: "zh-CN",
    viewport: { width: 1440, height: 950 },
    reducedMotion: "reduce",
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(30000);
  const errors = await openSession(page, "zh-CN");
  const w = whole(page);
  await w.demo();
  await w.confirmed();
  await w.source();
  await w.answers();
  await w.enter("mv-open");
  await w.space("mv-authorize");
  await w.enter("st-open");
  await w.enter("st-demo");
  await w.get("st-report").waitFor();
  await w.details("sj-open");
  await w.enter("sj-freeze");
  await w.enter("fd-open=a");
  await w.enter("fd-demo");
  const posts: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST") posts.push(r.method());
  });
  await w.details("fr-open");
  await w.enter("fr-lock");
  await page.locator("[data-fr-base]:focus").waitFor();
  await w.get("fr-decision=block").waitFor();
  assert.equal(await w.get("fr-count=a-quoteOnly").innerText(), "1 / 1");
  assert.equal(await w.get("fr-count=b-masked").innerText(), "1 / 1");
  await checkAnalysisPanel(w.get("fr-open"), "zh-CN-finding-review");
  const delivery = page
    .locator('[data-fr-go^="b-"]')
    .filter({ hasText: /0012，已确认/ })
    .first();
  await delivery.press("Enter");
  const focused = page.locator("[data-fe-area]:focus");
  await focused.waitFor();
  assert.match(
    await focused.evaluate((n: HTMLTextAreaElement) => n.value.slice(n.selectionStart, n.selectionEnd)),
    /0012，已确认/,
  );
  await w.enter("fe-back");
  assert.ok(await delivery.evaluate((n) => n === document.activeElement));
  await w.details("fr-ratings=b");
  await w.value("fr-grade=human-b", "fail");
  await w.value("fr-grade=outside-b", "fail");
  const citation = w.get("fr-pointer=b");
  const wrong = await citation
    .locator("option")
    .filter({ hasText: /原模型.*演示稿/ })
    .first()
    .getAttribute("value");
  assert.ok(wrong);
  await citation.selectOption(wrong);
  await w.get("fr-status=b").filter({ hasText: "位置不符" }).waitFor();
  await w.details("fr-fix=b");
  const row = await citation
    .locator("option")
    .filter({ hasText: /候选模型.*0012，已确认/ })
    .first()
    .getAttribute("value");
  assert.ok(row);
  await w.value("fr-pointer=fix-b", row);
  await w.get("fr-reason=b").fill("改指本轮候选模型交付行");
  await w.enter("fr-swap");
  await w.get("fr-grade=reverse-b").waitFor();
  assert.equal(await w.get("fr-side").first().getAttribute("data-fr-side"), "b");
  await w.value("fr-grade=reverse-b", "pass");
  await w.value("fr-pointer=reverse-b", row);
  await w.get("fr-status=b").filter({ hasText: "交换顺序后不一致" }).waitFor();
  await w.details("fr-replay");
  await w.value("fr-test", "answer");
  await page.locator('[data-fr-flips]:not([data-fr-flips="0"])').waitFor();
  assert.match(await w.get("fr-flips").innerText(), /新增推理 0 次/);
  await w.details("fr-cost");
  await w.get("fr-time=shared").fill("3");
  for (const side of ["a", "b"])
    for (const field of ["required", "reread", "repair"])
      await w.get("fr-time=" + side + "-" + field).fill("1");
  await w.get("fr-total").filter({ hasText: /9$/ }).waitFor();
  await page.setViewportSize({ width: 320, height: 840 });
  await checkAnalysisPanel(w.get("fr-open"), "zh-CN-finding-review-narrow");
  assert.deepEqual([...errors, ...w.send, ...posts], []);
});
