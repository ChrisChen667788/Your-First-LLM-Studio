import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium, webkit } from "playwright";
import { openSession } from "./fixtures/triage-session";
import { whole, answerSheet } from "./fixtures/whole-delivery";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

test("9.315 · a new reference only clears its own item and a cropped page cannot prove a removal", async (t) => {
  const engine = process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium;
  const browser = await engine.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({
    locale: "zh-CN",
    viewport: { width: 1500, height: 1000 },
    deviceScaleFactor: 1.5,
    reducedMotion: "reduce",
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(18000);
  const errors = await openSession(page, "zh-CN");
  const w = whole(page);
  await w.demo();
  await w.confirmed();
  await w.source();
  await w.answers();
  await w.enter("mv-open");
  await w.space("mv-authorize");
  await w.enter("mv-begin");
  await w.enter("mn-example");
  async function run() {
    await w.space("mn-consent");
    await w.enter("mn-apply");
    await page.locator("[data-mv-result]:focus").waitFor();
  }
  await run();
  await checkAnalysisPanel(w.get("mv-result"), "zh-CN-movement-desktop");
  await w.enter('mv-row="0016"');
  await w.get("mv-reference").fill("p2r1");
  assert.match(await w.get("mv-citation").innerText(), /不符/);
  await w.get("mv-reference").fill("v4");
  assert.match(await w.get("mv-citation").innerText(), /已核对/);
  await w.enter("mv-back");
  await w.enter('mv-row="0014"');
  assert.match(await w.get("mv-citation").innerText(), /过期/);
  await w.enter("mv-back");
  const sheet = answerSheet("a").replace("0014", "0016").split("\n").slice(0, 5).join("\n");
  for (const kind of ["partial", "full"]) {
    await w.enter("mv-edit");
    await w.value("mn-kind", kind);
    await w.get("mn-text").fill(sheet);
    if (kind === "full") await w.space("mn-complete");
    await run();
    assert.equal(await w.get("mv-step").count(), 0);
    assert.equal(
      await w.get('mv-row="0014"').getAttribute("data-kind"),
      kind === "full" ? "removed" : "pending",
    );
    const net = await w.get("mv-net").innerText();
    if (kind === "partial") assert.doesNotMatch(net, /\d/);
    else assert.match(net, /^0 kg$/);
  }
  await w.details("mv-history");
  assert.match(await w.get("mv-history").innerText(), /0 kg/);
  assert.deepEqual([...w.send, ...errors], []);
});
