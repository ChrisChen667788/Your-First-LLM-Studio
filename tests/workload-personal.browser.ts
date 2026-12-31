import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { chromium, webkit } from "playwright";
import { openSession } from "./fixtures/triage-session";

// Disposable storage, synthetic records, no model calls. This is not a user visit.
test("41, 44–45 · applied exceptions, private opt-in, setup isolation and guarded erasure", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const page = await browser.newPage({
    locale: "en",
    viewport: { width: 1240, height: 850 },
    serviceWorkers: "block",
    reducedMotion: "reduce",
  });
  page.setDefaultTimeout(11000);
  const errors = await openSession(page, "en");
  const get = (k: string) => page.locator("[data-" + k + "]:visible");
  const enter = (k: string) => get(k).press("Enter");
  const details = (k: string) => get(k).locator(":scope > summary").press("Enter");
  const tab = (n: number) => enter('use-page="' + n + '"');
  const field = (name: string, value: string) => get("use-field=" + name).selectOption(value);
  const journals = () =>
    page.evaluate(() =>
      Object.entries(localStorage).filter(
        ([k]) => k.startsWith("first-llm-studio:workload:") && k.endsWith(":journal"),
      ),
    );
  async function open(candidate: string) {
    await enter("cross-open=direct");
    await details("work-task=routine");
    await get("work-name=routine").fill("fixture-sensitive-task");
    await get("work-low=routine").fill("2");
    await get("work-high=routine").fill("2");
    assert.ok(await get("work-estimated=routine").isChecked());
    await get("cross-candidate").fill(candidate);
    await enter("cross-lock");
    await details("match=routine");
    for (const side of ["a", "b"]) {
      const key = "routine-" + side;
      await get("origin=" + key).selectOption("estimate");
      await get("cost=" + key + "-wait-0").fill(side === "a" ? "6" : "4.5");
      await get("cost=" + key + "-rate-0").fill("0");
      await get("delivery=" + key).selectOption("yes");
      await get("cost=" + key + "-review-0").fill("0");
    }
    await enter("cross-compare");
    await get("decision=all").waitFor();
    await enter("cross-follow");
  }
  async function adopt() {
    assert.equal(await get("use-open=personal").count(), 0);
    await get("adopt").selectOption("all");
    assert.ok(await get("adopt-save").isDisabled());
    await get("adopt-check").press("Space");
    await page.locator("[data-adopt-save]:enabled").waitFor();
    await enter("adopt-save");
    await get("saved-plan=all").waitFor();
    await enter("use-open=personal");
    await get("use-entry").waitFor();
    assert.equal(await get("use-row").count(), 0);
  }
  async function add(day: number, trial: boolean, apply = false) {
    if (trial && !(await get("use-trial").isChecked())) await get("use-trial").press("Space");
    await get("use-day").selectOption(String(day));
    await details("use-before");
    await field("stage", "draft");
    await field("result", trial && !apply ? "planned" : "other");
    await field("attempt", apply ? "skipped" : "tried");
    await details("use-why");
    await field("risk", "no");
    await field("late", "no");
    if (!trial) await field("reason", "quality");
    await details("use-costs");
    const times = { wait: trial ? (apply ? 40 : 20) : 60, read: 10, handoff: trial ? 0 : 30, human: 0, redo: 0 };
    for (const [k, v] of Object.entries(times)) await get("use-amount=" + k).fill(String(v));
    await field("ref", "paired");
    await get("use-amount=reference").fill("60");
    await enter("use-save");
    await get("use-row")
      .nth((trial ? 2 : 0) + day - 1)
      .waitFor();
    assert.equal(await get("use-field=result").inputValue(), "unknown");
  }
  await open("fixture-setup-B");
  await adopt();
  assert.match(await get("use-entry").innerText(), /fixture-setup-B/);
  await add(1, false);
  await add(2, false);
  await tab(3);
  await enter("use-pause");
  assert.ok(await get("use-store").isDisabled());
  await tab(0);
  assert.equal(await get("use-entry").count(), 0);
  await tab(3);
  await enter("use-pause");

  // Two qualifying jobs. Only one actually follows the exception.
  await tab(2);
  await get("trial-stage").selectOption("draft");
  await get("trial-cost=learning").fill("0");
  await get("trial-cost=check").fill("0");
  await get("trial-start-check").press("Space");
  await enter("trial-start");
  await get("trial-locked").waitFor();
  await tab(0);
  await add(1, true, true);
  await add(2, true);
  await tab(2);
  const metrics = await get("trial-actual").locator("b").allTextContents();
  assert.deepEqual(metrics.slice(0, 5), ["2", "0", "1", "1", "1"]);
  assert.match(metrics[5], /\b10\s*s/);
  await tab(1);
  await get('ledger-net="-80"').waitFor();

  await tab(3);
  await enter("use-preview-share");
  const bands = JSON.parse(await get("use-bands").innerText());
  assert.equal(bands.sample, false);
  assert.deepEqual(Object.keys(bands).sort(), ["format", "limited", "paths", "sample"]);
  assert.equal(Object.keys(bands.paths).length, 7);
  assert.ok(Object.values(bands.paths).every((v) => v === "suppressed"));
  const [file] = await Promise.all([page.waitForEvent("download"), enter("use-export")]);
  assert.deepEqual(JSON.parse(await readFile(await file.path(), "utf8")), bands);
  assert.deepEqual(await journals(), []);
  await enter("use-store");
  await get("use-persisted=true").waitFor();
  const [before] = await journals();
  assert.equal(JSON.parse(before[1]).history.length, 4);
  assert.doesNotMatch(before[1], /fixture-sensitive-task|fixture-setup/);
  await enter("use-close");
  await page.locator("[data-use-open=personal]:focus").waitFor();
  await enter("adopt-remove");
  await get("cross-review").getByRole("alert").filter({ hasText: "Clear linked entries" }).waitFor();
  assert.deepEqual(await journals(), [before]);

  // A different candidate cannot read or overwrite the first journal.
  await page.reload({ waitUntil: "networkidle" });
  await open("fixture-setup-C");
  await adopt();
  assert.match(await get("use-entry").innerText(), /fixture-setup-C/);
  await field("result", "human");
  await details("use-costs");
  await get("use-amount=takeover-start").fill("25");
  await get("use-amount=takeover-delivered").fill("23");
  assert.ok(await get("use-save").isDisabled());
  await get("use-amount=takeover-delivered").fill("30");
  await get("use-amount=human").fill("4");
  await enter("use-save");
  await get("use-row").waitFor();
  await tab(3);
  await enter("use-store");
  await get("use-persisted=true").waitFor();
  const other = (await journals()).find(([k]) => k !== before[0]);
  assert.ok(other);
  await page.reload({ waitUntil: "networkidle" });
  await open("fixture-setup-B");
  await get("saved-plan=all").waitFor();
  await enter("use-open=personal");
  await get("use-persisted=true").waitFor();
  assert.equal(await get("use-row").count(), 4);
  // A new page-only job must survive a trial erase on screen without leaking to disk.
  await get("use-day").selectOption("7");
  await field("result", "planned");
  await enter("use-save");
  await get("use-row").nth(4).waitFor();
  await tab(3);
  await get("use-period").selectOption("trial");
  await enter("use-erase");
  await get("use-privacy").getByText("Dependent decisions will be withdrawn.").waitFor();
  await enter("use-cancel-clear");
  assert.equal(await get("use-purge").count(), 0);
  assert.deepEqual(
    (await journals()).find(([k]) => k === before[0]),
    before,
  );
  await enter("use-erase");
  await enter("use-purge");
  await get("use-notice").filter({ hasText: "Selection cleared" }).waitFor();
  const kept = (await journals()).find(([k]) => k === before[0]);
  assert.ok(kept);
  assert.equal(JSON.parse(kept[1]).history.length, 2);
  assert.equal(JSON.parse(kept[1]).trial, undefined);
  await tab(0);
  assert.equal(await get("use-row").count(), 3);
  await tab(2);
  await get("work-trial").waitFor();
  assert.equal(await get("trial-actual").count(), 0);
  await tab(3);
  await enter("use-erase");
  await enter("use-purge");
  await get("use-persisted=false").waitFor();
  assert.deepEqual(await journals(), [other]);
  await enter("use-close");
  await page.locator("[data-use-open=personal]:focus").waitFor();
  await enter("adopt-remove");
  await get("adopt").waitFor();
  assert.deepEqual(await journals(), [other]);
  assert.deepEqual(errors, []);
});
