import assert from "node:assert/strict";
import test from "node:test";
import { chromium, webkit } from "playwright";
import { openSession } from "./fixtures/triage-session";

// Synthetic user actions on disposable browser storage. Never count as a real visit.
test("41–45 · personal input, persistent opt-in, reopen, mismatched setup and deletion", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const page = await browser.newPage({
    locale: "en",
    viewport: { width: 1240, height: 850 },
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(11000);
  const errors = await openSession(page, "en");
  const get = (k: string) => page.locator("[data-" + k + "]:visible");
  const enter = (k: string) => get(k).press("Enter");
  const saved = () =>
    page.evaluate(() => Object.entries(localStorage).filter(([k]) => k.startsWith("first-llm-studio:workload:")));
  async function load(candidate: string, n: string) {
    await enter("cross-open=direct");
    await get("work-task=routine").locator(":scope > summary").press("Enter");
    await get("work-name=routine").fill("fixture-sensitive-task");
    await get("work-low=routine").fill(n);
    await get("work-high=routine").fill(n);
    assert.ok(await get("work-estimated=routine").isChecked());
    await get("cross-candidate").fill(candidate);
    await enter("cross-lock");
    await get("match=routine").locator(":scope > summary").press("Enter");
    for (const side of ["a", "b"]) {
      const key = "routine-" + side;
      await get("origin=" + key).selectOption("estimate");
      await get("cost=" + key + "-wait-0").fill(side === "a" ? "6" : "4.5");
      await get("cost=" + key + "-rate-0").fill("0");
      await get("delivery=" + key).selectOption("yes");
      if (side === "b") await get("cost=" + key + "-review-0").fill("0");
    }
    await enter("cross-compare");
    await get("decision=unknown").waitFor();
    await get("result=keep").locator("[data-issue=review]").press("Enter");
    await get("match=routine").locator("summary:focus").waitFor();
    await get("cost=routine-a-review-0").fill("0");
    await enter("cross-compare");
    await get("decision=all").waitFor();
    assert.equal(await get("result=some").count(), 0);
    await enter("cross-follow");
  }
  await load("fixture-setup-B", "8");
  assert.deepEqual(await saved(), []);
  await get("adopt").selectOption("keep");
  await get("adopt-check").press("Space");
  await enter("adopt-save");
  await get("saved-plan=keep").waitFor();
  const before = await saved();
  assert.equal(before.length, 1);
  assert.doesNotMatch(JSON.stringify(before), /fixture-setup|fixture-sensitive-task/);
  await page.reload({ waitUntil: "networkidle" });
  await load("fixture-setup-C", "10");
  await get("adopt").selectOption("all");
  await get("adopt-check").press("Space");
  await page.locator("[data-adopt-save]:enabled").waitFor();
  assert.deepEqual(await saved(), before);
  await enter("cross-close");
  await page.locator("[data-cross-open=direct]:focus").waitFor();
  await load("fixture-setup-B", "10");
  await get("saved-plan=keep").waitFor();
  await get("week-audit").locator("summary").press("Enter");
  await get("actual=use0").fill("11");
  assert.deepEqual(await saved(), before);
  await enter("adopt-remove");
  await get("adopt").waitFor();
  assert.deepEqual(await saved(), []);
  assert.deepEqual(errors, []);
});
