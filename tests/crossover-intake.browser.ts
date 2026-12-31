import assert from "node:assert/strict";
import test from "node:test";
import { chromium, webkit } from "playwright";
import { openSession } from "./fixtures/triage-session";

test("9.250 · choose one authorized day, deduplicate copies, reject conflicts and undo locally", async (t) => {
  const engine = process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium;
  const browser = await engine.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({
    locale: "zh-CN",
    viewport: { width: 320, height: 920 },
    reducedMotion: "reduce",
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(15000);
  let calls = 0;
  page.on("request", (req) => {
    if (/\/api\/agent\/(?:continuation|chat|tool)(?:\/|$)/.test(new URL(req.url()).pathname)) calls++;
  });
  const errors = await openSession(page, "zh-CN");
  await page.locator("[data-cross-open=direct]:visible").first().press("Enter");
  await page.locator("[data-cross-demo]:visible").press("Enter");
  const panel = page.locator("[data-cross-work]:visible");
  const total = panel.locator("[data-work-total=routine]");
  const picker = panel.locator("[data-work-import]");
  const read = async (rows: unknown[]) => {
    // Exercise the recorded-data branch with synthetic fixtures only.
    const data = { format: "studio.workweek.v1", unit: "week", sample: false, days: rows };
    await picker.setInputFiles({
      name: "week.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(data)),
    });
  };
  const original = await total.innerText();
  assert.match(original, /12$/);
  await panel.locator("[data-work-load] > summary").press("Enter");
  const job = {
    id: "w1",
    task: "routine",
    kind: "original",
    attempts: ["draft", "edit", "final"],
    confirmed: "final",
    delivered: [],
  };
  const day = {
    date: "2026-01-05",
    authorized: true,
    tracked: ["routine", "incident"],
    missing: [],
    jobs: [job, { ...job, kind: "copy" }],
  };
  const other = {
    ...day,
    date: "2026-01-06",
    jobs: [{ ...job, id: "w2", attempts: ["other"], confirmed: "other" }],
  };
  const restricted = { ...day, date: "2026-01-07", authorized: false, tracked: [], jobs: [] };
  const apply = panel.locator("[data-work-apply]");
  const selected = panel.locator('[data-work-day="2026-01-05"]');
  await read([day, other, restricted]);
  await selected.waitFor();
  assert.ok(await apply.isDisabled());
  assert.ok(await panel.locator('[data-work-day="2026-01-07"]').isDisabled());
  await selected.press("Space");
  assert.equal(await total.innerText(), original);
  await panel.locator("[data-work-cancel]").press("Enter");
  await panel.locator("[data-work-import]:focus").waitFor();
  assert.equal(await total.innerText(), original);

  await read([day, other, restricted]);
  await selected.press("Space");
  await apply.press("Enter");
  await panel.locator("[data-work-import]:focus").waitFor();
  assert.match(await total.innerText(), / 1$/);
  await panel.locator("[data-work-task=routine] summary .cc-notice").waitFor();
  await panel.locator("[data-work-log] > summary").press("Enter");
  const log = panel.locator("[data-work-log]");
  assert.match(await log.innerText(), /2026-01-05/);
  assert.doesNotMatch(await log.innerText(), /2026-01-0[67]/);
  await log.locator("details > summary").press("Enter");
  assert.match(await log.innerText(), /draft → edit → final/);

  await read([{ ...day, jobs: [job, { ...job, confirmed: "draft" }] }]);
  await panel.locator("[data-work-load] [role=alert]").waitFor();
  assert.match(await total.innerText(), / 1$/);
  await panel.locator("[data-work-undo]").press("Enter");
  await panel.locator("[data-work-import]:focus").waitFor();
  assert.equal(await total.innerText(), original);
  assert.equal(await log.count(), 0);

  await panel.locator("[data-work-task=routine] > summary").press("Enter");
  const low = panel.locator("[data-work-low=routine]");
  await low.fill("13");
  await panel.locator('[data-work-low=routine][aria-invalid="true"]').waitFor();
  assert.ok(await picker.isDisabled());
  await low.fill("8");
  assert.match(await total.innerText(), /8–12$/);
  await panel.locator("[data-work-add]").press("Enter");
  await panel.locator("[data-work-name]:focus").waitFor();
  assert.deepEqual(errors, []);
  assert.equal(calls, 0);
});
