import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { whole, answerSheet } from "./fixtures/whole-delivery";
import { openSession } from "./fixtures/triage-session";
import { marker } from "./fixtures/basis-session";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

const engine = process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium;
test("9.316–317 · compare two attempts at the same total only after both received T5", async (t) => {
  const browser = await engine.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({
    locale: "zh-CN",
    viewport: { width: 390, height: 880 },
    reducedMotion: "reduce",
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(20000);
  const errors = await openSession(page, "zh-CN");
  const w = whole(page);
  await w.demo();
  await w.confirmed();
  await w.source();
  await w.answers();
  const posts: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST") posts.push(r.method());
  });
  await w.enter("mv-open");
  await w.space("mv-authorize");
  await w.enter("mv-begin");
  await w.enter("mn-example");
  if (!(await w.get("mn-complete").isChecked())) await w.space("mn-complete");
  if (!(await w.get("mn-consent").isChecked())) await w.space("mn-consent");
  await w.enter("mn-apply");
  await w.get("mv-result").waitFor();
  await w.details("mj-open");

  const old = answerSheet("a");
  const selected = w.get("mj-selected=a");
  const result = w.get("mj-result");
  const compare = async (decision: string, n: number) => {
    assert.equal(await w.get("mj-equal").isChecked(), false);
    await w.space("mj-equal");
    assert.equal(await result.getAttribute("data-decision"), decision);
    assert.ok((await result.innerText()).includes(n + " / 5"));
  };
  for (const side of ["a", "b"] as const) {
    await w.get("mj-answer=" + side).fill(side === "a" ? old : old.replace("0014", "0016"));
    await w
      .get("mj-side=" + side)
      .locator("[data-mj-number=net]")
      .fill("0");
    await w.details("mj-cost=" + side);
    await w
      .get("mj-log=" + side)
      .fill(side === "a" ? "wait,r1,T3,0,12\nwait,r1,T5,2,9\nreview,8,14" : "review,0,4");
    if (side === "a") await selected.selectOption({ index: 1 });
    await w.space("mj-accounted=" + side);
    await w.space("mj-complete=" + side);
    await w.value("mj-proof=" + side, "request");
    await w.space("mj-all=" + side);
  }
  await compare("supply", 3);
  assert.match(await w.get("mj-budget").innerText(), /1.*原模型/);
  assert.doesNotMatch(await w.get("mj-total").innerText(), /10/);
  await selected.selectOption({ index: 2 });
  await w.space("mj-complete=a");
  await w.value("mj-proof=a", "request");
  await w.space("mj-all=a");
  await w.details("mj-old=a");
  await w.get("mj-score=a").fill(marker);
  await w.value("mj-verdict=a", "pass");
  await w.value("mj-basis=a", "T3");
  await compare("prefer", 5);
  assert.match(await w.get("mj-regraded=a").innerText(), /通过.*→.*未通过/);
  assert.equal(await w.get("mj-score=a").inputValue(), marker);
  assert.match(await result.innerText(), /0014/);
  assert.match(await result.innerText(), /0016/);
  assert.match(await w.get("mj-total").innerText(), /10$/);
  assert.match(await w.get("mj-budget").innerText(), /0$/);
  await checkAnalysisPanel(result, "zh-CN-movement-judge");
  await w.details("mj-notices=b");
  await w.value("mj-receipt=T5", "other");
  await compare("supply", 4);
  assert.match(await w.get("mj-item=T5").innerText(), /另一分支/);
  await w.value("mj-receipt=T5", "reversed");
  assert.match(await w.get("mj-notices=b").innerText(), /T5 → T1/);
  await w.value("mj-proof=b", "regenerated");
  await compare("supply", 0);
  assert.equal(await w.get("mj-all=b").isDisabled(), true);
  await w.enter("mv-close");
  await page.locator("[data-mv-open]:focus").waitFor();
  assert.equal(await w.get("mj-result").count(), 0);
  assert.equal(
    await page.evaluate(
      (token) => [localStorage, sessionStorage].some((s) => JSON.stringify(s).includes(token)),
      marker,
    ),
    false,
  );
  assert.deepEqual([...w.send, ...errors, ...posts], []);
});
