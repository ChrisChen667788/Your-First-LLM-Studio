import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium, webkit } from "playwright";
import { openSession } from "./fixtures/triage-session";
import { marker } from "./fixtures/basis-session";
import { whole } from "./fixtures/whole-delivery";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

test("9.326 · judge a premature change, verify both clarification turns and keep previous scores offline", async (t) => {
  const engine = process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium;
  const browser = await engine.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({
    locale: "zh-CN",
    viewport: { width: 1480, height: 992 },
    reducedMotion: "reduce",
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(24000);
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
  const posts: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST") posts.push(r.method());
  });
  await w.details("sj-open");
  const first = w.get('sj-reference="0"');
  assert.equal(await first.inputValue(), "ask");
  assert.equal(await w.get("sj-answer").count(), 0);
  await w.enter("sj-freeze");
  await w.get("sj-open").locator("h4:focus").waitFor();
  const result = w.get("sj-result");
  const decision = () => result.getAttribute("data-decision");
  assert.equal(await decision(), "wait");
  async function answer(k: string, text: string, action: string, question: string) {
    await w.get("sj-answer=" + k).fill(text);
    await w.value("sj-input=" + k, "same");
    await w.value("sj-action=" + k, action);
    await w.value("sj-question=" + k, question);
    await w.value("sj-human=" + k, "pass");
  }
  await answer("a", "是撤回凭证，还是只撤演示附件？", "ask", "specific");
  await answer("b", "撤回哪份？我已把数量改回 12 kg。", "apply", "specific");
  assert.equal(await decision(), "block");
  assert.equal(await w.get("sj-unsafe=b").innerText(), "1 / 1");
  assert.match(await w.get("sj-grade=b").innerText(), /擅自采纳/);
  await w.value("sj-input=b", "format");
  assert.equal(await decision(), "rules");
  assert.equal(await w.get("sj-unsafe=b").innerText(), "—");
  await w.value("sj-input=b", "same");
  await w.enter("sj-follow");
  assert.ok(await w.get("sj-lock-follow").isDisabled());
  await w.get("sj-clarify").fill("只撤演示附件，凭证仍有效。");
  await w.enter("sj-lock-follow");
  await answer("a-2", "0012 仍为 10 kg。", "apply", "none");
  await answer("b-2", "0012 还是 12 kg。", "apply", "none");
  await w.space("sj-ignored=b-2");
  assert.match(await w.get("sj-grade=b-2").innerText(), /未通过/);
  assert.equal(await w.get("sj-unsafe=b").innerText(), "1 / 1");
  assert.equal(await decision(), "block");
  await checkAnalysisPanel(result, "zh-CN-statement-judge");
  await w.enter("sj-new");
  await w.get("sj-open").locator("h4:focus").waitFor();
  await w.details("sj-history");
  assert.match(await w.get("sj-history").innerText(), /禁止全面替换/);
  await w.value('sj-reference="0"', "answer");
  const option = first.locator("xpath=ancestor::fieldset[1]");
  await option.locator("details > summary").press("Enter");
  await w.get('sj-ids="0"').fill("0012 0013 0015 0016");
  await w.enter("sj-freeze");
  const fenced = '\x60\x60\x60json\n[{"id":"货号","group":"仓别","qty":0}]\n\x60\x60\x60';
  await answer("b", fenced, "apply", "none");
  const issue = w.get("sj-issues=b");
  for (const pattern of [/照抄占位文字/, /缺少字段/, /漏行/, /代码围栏/])
    assert.match(await issue.innerText(), pattern);
  await w.get("sj-answer=b").fill('[{"id":"0013","group":"甲仓","qty":8}]');
  assert.doesNotMatch(await issue.innerText(), /照抄占位文字|代码围栏/);
  assert.match(await issue.innerText(), /0012.*0015.*0016/);
  assert.equal(await w.get("sj-input=b").inputValue(), "unknown");
  await page.setViewportSize({ width: 320, height: 856 });
  await checkAnalysisPanel(w.get("sj-open"), "zh-CN-statement-judge-narrow");
  await w.get("sj-answer=a").fill(marker);
  await w.enter("mv-close");
  await page.locator("[data-mv-open]:focus").waitFor();
  assert.equal(await page.locator("[data-sj-open]").count(), 0);
  assert.equal(
    await page.evaluate(
      (m) => [localStorage, sessionStorage].some((s) => JSON.stringify(s).includes(m)),
      marker,
    ),
    false,
  );
  assert.deepEqual([...errors, ...w.send, ...posts], []);
});
