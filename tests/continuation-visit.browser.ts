import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import test from "node:test";
import { chromium, webkit, type Page } from "playwright";
import { openSession } from "./fixtures/triage-session";

const engine = process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium;
// Synthetic transcript, independently specified expected spans, positions and rules.
const checks = ["claim", "hold", "quantity"];
const facts = [
  { role: "goal", turn: 2, text: "准备工单" },
  { role: "quantity", turn: 7, text: "两张" },
  { role: "hold", turn: 7, text: "先别提交" },
] as const;
const left = ["… 1", "准备工单，一共三张。", "… 3", "… 4", "… 5", "… 6"];
const right = [...left, "改成两张，先别提交。"];
const cells = ["A0", "A1", "B0", "B1"];

async function prepare(page: Page) {
  await page.locator('[data-triage-turn="7"]').click();
  await page.locator("[data-triage-symptom]").selectOption("revision");
  const picker = page.locator("[data-triage-intent] details:has([data-intent-turn])");
  for (const { role, turn, text } of facts) {
    if (!(await picker.locator("[data-intent-turn]").isVisible())) await picker.locator("summary").click();
    await picker.locator("[data-intent-turn]").selectOption(String(turn));
    const sentence = await picker.locator('[data-intent-source="' + turn + '"]').inputValue();
    const start = sentence.indexOf(text);
    assert.ok(start >= 0 && sentence.lastIndexOf(text) === start);
    await picker.locator("[data-intent-role]").selectOption(role);
    await picker.locator("[data-intent-quote]").fill(sentence.slice(start, start + text.length));
    await picker.locator("[data-intent-add]").click();
    await page
      .locator('[data-intent-current="' + role + '"]')
      .filter({ hasText: text })
      .waitFor();
  }
  await page.locator('[data-triage-page="study"]').click();
  await page.locator("[data-study-begin]").click();
}

async function resume(page: Page) {
  await page.locator("[data-triage-open]").click();
  await page.locator("[data-triage-restore]").click();
  await page.locator('[data-study-match="true"]').waitFor();
}

async function ready(page: Page) {
  await page.locator("[data-cfg-level]").waitFor();
  await page.locator('[data-cell="B1"][data-state="missing"]').waitFor();
}

async function measure(page: Page, run: () => Promise<void>, requests: () => number) {
  // Timing begins on a loaded transcript after the same warm-up, and ends
  // as soon as the fourth empty cell is ready. No answer is generated.
  await page.reload({ waitUntil: "networkidle" });
  await page.locator('[data-triage-turn="7"]').waitFor();
  assert.equal(await page.locator("[data-triage-dialog]").count(), 0);
  await page.evaluate(() => {
    // Record DOM readiness separately from the automation driver's polling.
    const clock = document.documentElement.dataset;
    const observer = new MutationObserver(() => {
      if (clock.started && document.querySelector('[data-cell="B1"][data-state="missing"]')) {
        clock.readyMs = String(Math.round(window.performance.now() - Number(clock.started)));
        observer.disconnect();
      }
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-state"],
    });
    document.addEventListener(
      "click",
      () => {
        clock.started = String(window.performance.now());
      },
      { capture: true, once: true },
    );
    document.addEventListener("input", (e) => {
      if (!(e.target instanceof HTMLInputElement) || !e.target.matches("[data-intent-quote]") || !e.target.value)
        return;
      document.documentElement.dataset.reentered = String(
        Number(document.documentElement.dataset.reentered ?? 0) + 1,
      );
    });
  });
  const calls = requests();
  const start = performance.now();
  await run();
  await ready(page);
  const elapsedMs = Math.round(performance.now() - start);
  const domReadyMs = await page.evaluate(() => Number(document.documentElement.dataset.readyMs));
  assert.ok(Number.isFinite(domReadyMs) && domReadyMs >= 0);
  const repeatedEntries = await page.evaluate(() => Number(document.documentElement.dataset.reentered ?? 0));
  const actualChecks = await page
    .locator("[data-study-rule]:checked")
    .evaluateAll((inputs) => inputs.map((i) => i.getAttribute("data-study-rule")).sort());
  const actualCells = await page
    .locator("[data-cell]")
    .evaluateAll((items) => items.map((i) => i.getAttribute("data-cell")).sort());
  const raw = JSON.parse(await page.locator("[data-study-format]").inputValue()) as {
    records: { cell: string; key: string }[];
  };
  const keys = raw.records.map((r) => [r.cell, r.key]);
  const observedLeft = await page.locator("[data-ci-left] pre").allTextContents();
  const observedRight = await page.locator("[data-ci-right] pre").allTextContents();
  const selected = await page.locator("[data-ci-turn]").inputValue();
  const decision = await page.locator("[data-study-decision]").inputValue();
  const mode = await page.locator("[data-ci-mode]").inputValue();
  const missedChecks = checks.filter((k) => !actualChecks.includes(k)).length;
  const inputMismatches =
    Number(JSON.stringify(observedLeft) !== JSON.stringify(left)) +
    Number(JSON.stringify(observedRight) !== JSON.stringify(right));
  assert.deepEqual(actualChecks, checks);
  assert.deepEqual(actualCells, cells);
  assert.deepEqual(
    keys.map(([cell]) => cell),
    cells,
  );
  assert.equal(new Set(keys.map(([, key]) => key)).size, 4);
  assert.equal(await page.locator('[data-state="filled"][data-cell]').count(), 0);
  assert.equal(selected, "7");
  assert.equal(decision, "reply");
  assert.equal(mode, "restore");
  assert.equal(inputMismatches, 0);
  assert.equal(missedChecks, 0);
  return {
    keys,
    metrics: {
      repeatedEntries,
      inputMismatches,
      missedChecks,
      elapsedMs,
      domReadyMs,
      modelRequests: requests() - calls,
    },
  };
}

test("9.249 · 48 · prepare the same four empty cells manually and by reopening a saved design", async (t) => {
  const browser = await engine.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "zh-CN", serviceWorkers: "block", reducedMotion: "reduce" });
  page.setDefaultTimeout(15000);
  let requests = 0;
  page.on("request", (request) => {
    if (/\/api\/agent\/(?:continuation|chat|tool)(?:\/|$)/.test(new URL(request.url()).pathname)) requests++;
  });
  const errors = await openSession(page, "zh-CN");
  await prepare(page);
  await ready(page);
  const manual = await measure(
    page,
    () => prepare(page),
    () => requests,
  );
  const savedAt = performance.now();
  await page.locator("[data-study-save]").click();
  await page.locator("[data-study-status]").filter({ hasText: "已保存在本机" }).waitFor();
  const saveMs = Math.round(performance.now() - savedAt);
  const reopened = await measure(
    page,
    () => resume(page),
    () => requests,
  );
  const mismatchedCells = manual.keys.filter(
    ([cell, key], i) => reopened.keys[i][0] !== cell || reopened.keys[i][1] !== key,
  ).length;
  console.log(
    JSON.stringify({
      case: "continuation-48",
      fixture: "triage-session",
      scripted: true,
      browser: engine.name(),
      manual: manual.metrics,
      saveMs,
      reopened: reopened.metrics,
      mismatchedCells,
      requests,
    }),
  );
  assert.equal(manual.metrics.repeatedEntries, 3);
  assert.equal(reopened.metrics.repeatedEntries, 0);
  assert.equal(mismatchedCells, 0);
  assert.equal(requests, 0);
  // A separately timed off-line file check. Keep the private transcript in this browser.
  const receipt = JSON.parse(await page.locator("[data-study-format]").inputValue());
  type Row = { at: number; answer: { text: string }; key: string; group: string; id: string; answerId: string };
  const importRows = async (records: Row[]) => {
    await page.locator("[data-study-import]").setInputFiles({
      name: "four.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify({ format: receipt.format, records })),
    });
    await page.locator("[data-study-import]:enabled").waitFor();
  };
  const rows: Row[] = receipt.records.map((r: Row) => ({
    ...r,
    at: Date.now() - 1000,
    answer: { text: "两张，先别提交。" },
  }));
  await importRows(rows);
  await page.locator("[data-cell][data-state=filled]").nth(3).waitFor();
  assert.equal(await page.locator("[data-effect=limited]").count(), 3);
  await importRows([{ ...rows[0], key: rows[1].key }]);
  await page.locator("[data-grid] fieldset [role=status]").filter({ hasText: /./ }).waitFor();
  assert.equal(await page.locator("[data-cell][data-state=filled]").count(), 4);
  await importRows(
    rows.map((r: Row) => ({ ...r, group: "expired", id: r.id + "-old", answerId: r.answerId + "-old", at: 1 })),
  );
  await page.locator("[data-study-fresh]").press("Enter");
  assert.equal(await page.locator("[data-cell][data-state=missing]").count(), 4);
  await page.locator("[data-batch]").selectOption("run-1");
  assert.equal(await page.locator("[data-cell][data-state=filled]").count(), 4);
  assert.equal(requests, 0);
  assert.deepEqual(errors, []);
});
