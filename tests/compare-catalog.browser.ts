import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";
import { agentTargets } from "@/lib/agent/catalog";

test("Compare keeps an external pinned model through a catalog error and requires a new choice if it disappears", async t => {
  const base = process.env.BENCHMARK_BROWSER_BASE_URL || "http://localhost:3011";
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const context = await browser.newContext({ locale: "zh-CN" });
  const page = await context.newPage();
  const local = agentTargets.find(target => target.execution === "local")!;
  const user = { ...local, id: "user-endpoint-regression", label: "测试端点 · Q5", runtimeOwnership: "user-managed" };
  let mode: "error" | "available" | "removed" = "error";
  await context.route("**/api/agent/targets?scope=evaluation", route => route.fulfill({
    status: mode === "error" ? 503 : 200,
    json: mode === "error" ? {error:"catalog unavailable"} : {ok:true,targets:mode === "available" ? [local,user] : [local]},
  }));
  await page.goto(base + "/robots.txt");
  await page.evaluate(id => localStorage.setItem("compare-studio:v1", JSON.stringify({selectedTargetId:id,compareTargetIds:[id]})),user.id);
  await page.goto(base + "/compare");
  const selector = page.getByRole("combobox",{name:/固定模型|Pinned comparison model/});
  const retry = page.getByRole("button",{name:/^重试$|^Retry$/});
  await retry.waitFor();
  assert.ok(await selector.isDisabled());
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("compare-studio:v1")!).selectedTargetId),user.id);
  mode="available";
  await retry.click();
  await page.waitForFunction(id => Array.from(document.querySelectorAll("select")).some(s => !s.disabled && s.value === id), user.id);
  assert.equal(await selector.inputValue(),user.id);
  const second = await context.newPage();
  await second.goto(base+"/robots.txt");
  mode="removed";
  await second.evaluate(() => localStorage.setItem("evaluation-targets-changed","removed"));
  await page.getByRole("alert").filter({hasText:/固定模型不可用|unavailable/}).waitFor();
  assert.equal(await selector.inputValue(),user.id);
  assert.ok(await page.locator("fieldset:disabled").count());
  await selector.selectOption(local.id);
  await page.waitForFunction(() => !document.querySelector("fieldset:disabled"));
});
