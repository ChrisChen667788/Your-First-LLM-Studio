import assert from "node:assert/strict";
import test from "node:test";
import { chromium, webkit } from "playwright";
import { agentTargets } from "@/lib/agent/catalog";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

test("Context check uses the selected order, protects freezing and exposes only numeric totals", async (t) => {
  const browser = await (process.env.CONTEXT_WEBKIT ? webkit : chromium).launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "zh-CN", viewport: { width: 320, height: 860 } });
  const first = agentTargets.find((row) => row.execution === "local")!;
  const models = [first, { ...first, id: "second" }, { ...first, id: "third" }];
  const writes: string[] = [];
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    if (req.method() !== "GET") writes.push(req.url());
    const variants = Object.fromEntries(models.map((m) => [JSON.stringify([m.id, "standard"]), m.id]));
    return route.fulfill({
      json: {
        ok: true,
        targets: models,
        regressions: [],
        sessions: [],
        promptSets: [],
        variants,
        destinations: variants,
      },
    });
  });
  await page.goto(
    new URL("/benchmarks/upgrade", process.env.BENCHMARK_BROWSER_BASE_URL || "http://localhost:3011").href,
  );
  const modelsUI = page.locator("[data-model-choice]");
  await modelsUI.first().selectOption(first.id);
  await modelsUI.nth(1).selectOption("second");
  const pane = page.locator("#context-check");
  const summary = pane.locator(":scope > summary");
  await summary.press("Enter");
  const approve = page.locator("#approve-dispatch");
  await approve.check();
  const guard = pane.locator("[data-context=protect]");
  await guard.check();
  await page.locator("#approve-dispatch:disabled").waitFor();
  const sheet = pane.locator("textarea");
  await sheet.fill("1 5 4\n1 4 3");
  await pane.getByRole("alert").waitFor();
  await page.setViewportSize({ width: 320, height: 1800 });
  await checkAnalysisPanel(pane, "context-invalid");
  await sheet.fill("");
  await pane.getByRole("button", { name: "填入全部题序" }).click();
  const input = await sheet.inputValue();
  assert.match(input, /^1\t\?\t\?/);
  await sheet.fill(input.replaceAll("?", "300"));
  const windows = pane.locator("[data-context=limits]");
  await windows.first().fill("8192");
  await windows.nth(1).fill("512");
  await page.locator("#approve-dispatch:disabled").waitFor();
  await windows.nth(1).fill("8192");
  await approve.check();
  await pane.locator("[data-context=budget]").fill("10");
  await page.locator("#approve-dispatch:disabled").waitFor();
  await pane.locator("[data-context=budget]").fill("");
  await approve.check();
  await sheet.fill(input.replaceAll("?", "4000"));
  await page.locator("#approve-dispatch:disabled").waitFor();
  await page.setViewportSize({ width: 1280, height: 950 });
  await pane.getByText("改用其他窗口", { exact: true }).click();
  await pane.getByRole("button", { name: "应用 8192", exact: true }).click();
  await approve.check();
  await pane.getByText("分享前查看摘要", { exact: true }).click();
  const receipt = JSON.parse(await pane.locator("pre").innerText());
  assert.equal(receipt.requestWindow, 8192);
  assert.equal(receipt.fits, receipt.tasks);
  await page.setViewportSize({ width: 1280, height: 2300 });
  await checkAnalysisPanel(pane, "context-filled");
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await pane.getByText("分享前查看摘要", { exact: true }).click();
  await pane.getByText("改用其他窗口", { exact: true }).click();
  await pane.locator("details > summary").first().click();
  await pane.locator("select").first().selectOption("over");
  await pane.getByText("没有符合条件的题目。", { exact: true }).waitFor();
  await checkAnalysisPanel(pane, "context-filtered");
  await pane.locator("select").first().selectOption("all");
  await pane.locator("select").nth(1).selectOption("slack");
  await pane.locator("[data-context=budget]").fill("34048");
  await pane.getByRole("button", { name: "应用 4 × 2 × 1", exact: true }).click();
  assert.equal(await sheet.inputValue(), "");
  await page.locator("#approve-dispatch:disabled").waitFor();
  await pane.getByRole("button", { name: "填入全部题序" }).click();
  const reduced = await sheet.inputValue();
  assert.equal(reduced.split("\n").length, 4);
  await sheet.fill(reduced.replaceAll("?", "300"));
  await modelsUI.nth(1).selectOption("third");
  assert.equal(await sheet.inputValue(), "");
  await page.locator("#approve-dispatch:disabled").waitFor();
  await guard.uncheck();
  await approve.check();
  if (process.env.CONTEXT_LANGUAGES) {
    for (const lang of ["zh-CN", "zh-TW", "en", "ko", "ja"]) {
      await page.evaluate((lang) => localStorage.setItem("agent-ui-locale", lang), lang);
      await page.reload();
      await page.locator('html[lang="' + lang + '"]').waitFor();
      await modelsUI.first().selectOption(first.id);
      await modelsUI.nth(1).selectOption("second");
      await summary.press("Enter");
      await sheet.fill("1 123 ?\n1 45 88");
      await pane.getByRole("alert").waitFor();
      await page.setViewportSize({ width: 320, height: 2200 });
      for (const colorScheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
        await checkAnalysisPanel(pane, "context-" + lang + "-" + colorScheme);
      }
    }
  }
  assert.deepEqual(writes, []);
});

async function openGuardedWorksheet(t: import("node:test").TestContext) {
  const browser = await (process.env.CONTEXT_WEBKIT ? webkit : chromium).launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "zh-CN", viewport: { width: 720, height: 900 } });
  page.setDefaultTimeout(15000);
  const first = agentTargets.find((row) => row.execution === "local")!;
  const targets = [first, { ...first, id: "worksheet-b" }];
  const variants = Object.fromEntries(targets.map((row) => [JSON.stringify([row.id, "standard"]), row.id]));
  const writes: string[] = [];
  await page.route("**/api/**", (route) => {
    if (route.request().method() !== "GET") writes.push(route.request().method());
    return route.fulfill({
      json: {
        ok: true,
        targets,
        variants,
        destinations: variants,
        sessions: [],
        regressions: [],
        promptSets: [],
      },
    });
  });
  await page.goto(
    new URL("/benchmarks/upgrade", process.env.BENCHMARK_BROWSER_BASE_URL || "http://127.0.0.1:3011").href,
  );
  const models = page.locator("[data-model-choice]");
  await models.first().selectOption(first.id);
  await models.nth(1).selectOption(targets[1].id);
  await page.locator("#approve-dispatch:enabled").waitFor();
  const pane = page.locator("#context-check");
  await pane.locator(":scope > summary").press("Enter");
  const guard = pane.locator("[data-context=protect]");
  await guard.press("Space");
  await page.locator("#approve-dispatch:disabled").waitFor();
  return { page, pane, guard, writes };
}

test("2.28.3 keyboard link from a blocked review returns to the context worksheet", async (t) => {
  const { page, pane, writes } = await openGuardedWorksheet(t);
  const link = page.locator('#upgrade-review a[href="#context-check"]');
  await link.press("Enter");
  await page.waitForURL("**#context-check");
  await pane.locator("textarea").waitFor();
  assert.equal(await page.locator("#approve-dispatch").isDisabled(), true);
  assert.deepEqual(writes, []);
});

test("2.29.3 clearing counts restores editor focus without dropping service windows or protection", async (t) => {
  const { page, pane, guard, writes } = await openGuardedWorksheet(t);
  const counts = pane.locator("textarea");
  const limits = pane.locator("[data-context=limits]");
  await limits.first().fill("4096");
  await limits.nth(1).fill("5120");
  await counts.fill("1 234 ?");
  await pane.getByRole("button", { name: "填入全部题序" }).press("Enter");
  assert.match(await counts.inputValue(), /^1\t234\t\?/);
  await pane.getByRole("button", { name: "清空计数" }).press("Enter");
  assert.equal(await counts.inputValue(), "");
  assert.ok(await counts.evaluate((node) => node === document.activeElement));
  assert.deepEqual(
    await limits.evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value)),
    ["4096", "5120"],
  );
  assert.ok(await guard.isChecked());
  assert.ok(await page.locator("#approve-dispatch").isDisabled());
  assert.deepEqual(writes, []);
});
