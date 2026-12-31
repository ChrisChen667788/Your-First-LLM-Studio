import assert from "node:assert/strict";

import test from "node:test";
import { chromium, webkit } from "playwright";
import { openSession } from "./fixtures/triage-session";

// Disposable storage, synthetic records, no model calls. This is not a user visit.
test("9.279 · resume only the original selection and hand a fresh checklist to model C", async (t) => {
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

  const secret = "confidential-reply-443";
  const candidate = "fixture-setup-B";
  const journal = async () => JSON.parse((await journals())[0][1]);
  async function material(text: string) {
    await get("ad-src=text").fill(text);
    await enter("ad-src=preview");
    await get('ad-pick="0"').press("Space");
    await enter("ad-src=add");
    await get('ad-remove="0"').waitFor();
    await enter("ad-next");
    await get("match-text").fill(secret + "\n\nAdditional note");
    await get("match-source").first().press("Space");
    await get("match-owner").selectOption("human");
    await enter("match-apply");
    await get("match-remove").waitFor();
  }
  await open(candidate);
  await adopt();
  await tab(4);
  await enter("ad-start");
  await material(secret);
  await enter("ad-bookmark");
  await get("use-persisted=true").waitFor();
  assert.deepEqual((await journal()).history, []);
  assert.deepEqual((await journal()).pending.positions, [0]);
  assert.doesNotMatch(JSON.stringify(await journals()), /confidential-reply|fixture-setup|fixture-sensitive/);
  await page.reload({ waitUntil: "networkidle" });
  await open(candidate);
  await get("saved-plan=all").waitFor();
  await enter("use-open=personal");
  await tab(4);
  await enter("ad-resume");
  assert.equal(await get("ad-src=text").inputValue(), "");
  await material(secret + "-changed");
  await enter("ad-bookmark");
  await get("ad-desk").getByRole("alert").first().waitFor();
  await enter("ad-next");
  await field("result", "human");
  assert.ok(await get("ad-approve").isDisabled());
  await enter("ad-clear");
  await enter("ad-resume");
  await material(secret);
  await enter('match-part="1"');
  await get("match-owner").selectOption("human");
  await enter("match-apply");
  await get("match-remove").waitFor();
  await enter("ad-bookmark");
  await get("ad-bookmark").filter({ hasText: "✓" }).waitFor();
  await enter("ad-next");
  await field("result", "human");
  await field("attempt", "tried");
  await field("human", "rewrite");
  await get("ad-approve").press("Space");
  await enter("ad-save");
  await get("ad-added").waitFor();
  await tab(3);
  await enter("use-store");
  await get("use-persisted=true").waitFor();
  assert.equal((await journal()).history.length, 1);
  assert.equal((await journal()).history[0].row.proof.parts, 2);
  assert.equal((await journal()).pending, undefined);
  assert.doesNotMatch(JSON.stringify(await journals()), /confidential-reply|fixture-setup|fixture-sensitive/);
  await tab(4);
  await details("adopt-handoff");
  await get("adopt-job").selectOption({ index: 1 });
  await get("adopt-stage").selectOption("draft");
  await get("adopt-condition").selectOption("rewrite");
  await enter("adopt-add");
  await enter("adopt-revert");
  await enter("adopt-add");
  await enter("use-close");
  await get("third-task").selectOption("routine");
  await enter("third");
  await get("ad-checklist").waitFor();
  assert.doesNotMatch(await get("ad-checklist").innerText(), /confidential-reply|443/);
  await get("ad-checklist").getByRole("button").press("Enter");
  assert.equal(await get("ad-checklist").count(), 0);
  assert.deepEqual(errors, []);
});
