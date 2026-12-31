import assert from "node:assert/strict";
import test from "node:test";
import { chromium, webkit, type Page } from "playwright";
import { openSession } from "./fixtures/triage-session";

const engine = process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium;
const roles = ["goal", "quantity", "hold"] as const;
type Role = typeof roles[number];
type Answer = Record<Role, { turn: number; text: string }>;

// Fixed independently of the app's draft generator and restored state.
const expected: Answer = {
  goal: { turn: 2, text: "准备工单" },
  quantity: { turn: 7, text: "两张" },
  hold: { turn: 7, text: "先别提交" },
};

async function stageBookmark(page: Page) {
  await page.locator('[data-triage-turn="7"]').click();
  await page.locator("[data-triage-symptom]").selectOption("revision");
  const picker = page.locator("[data-triage-intent] details:has([data-intent-turn])");
  for (const role of roles) {
    if (!(await picker.locator("[data-intent-turn]").isVisible())) await picker.locator("summary").click();
    const { turn, text } = expected[role];
    await picker.locator("[data-intent-turn]").selectOption(String(turn));
    const source = picker.locator('[data-intent-source="' + turn + '"]');
    const original = await source.inputValue();
    const begin = original.indexOf(text);
    assert.ok(begin >= 0 && original.lastIndexOf(text) === begin);
    await picker.locator("[data-intent-role]").selectOption(role);
    await picker.locator("[data-intent-quote]").fill(original.slice(begin, begin + text.length));
    await picker.locator("[data-intent-add]").click();
    assert.equal(await page.locator('[data-intent-current="' + role + '"]').innerText(), text);
  }
  await page.locator('[data-triage-page="history"]').click();
  await page.locator("[data-triage-next]:visible").selectOption("query");
  await page.locator("[data-triage-save]:visible").click();
  await page.locator("[data-triage-notice]:visible").filter({ hasText: "已保存在本机" }).waitFor();
}

// Count a location only when the requested evidence becomes readable. This is
// a direct lookup baseline with known turn numbers, not a simulated slow scan.
// Navigation clicks, scrolling and the initial bookmark setup are not locations.
async function restart(page: Page) {
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator('[data-triage-turn="7"]').waitFor();
  assert.equal(await page.locator("[data-triage-dialog]").count(), 0);
  await page.evaluate(() => {
    document.addEventListener("input", event => {
      const target = event.target;
      if (!(target instanceof HTMLElement) || !target.matches("textarea, input[type=text], [data-intent-quote]")) return;
      document.documentElement.dataset.reentries = String(Number(document.documentElement.dataset.reentries ?? 0) + 1);
    });
  });
}
const entries = (page: Page) => page.evaluate(() => Number(document.documentElement.dataset.reentries ?? 0));

async function manualVisit(page: Page) {
  const located: number[] = [];
  async function locate(turn: number) {
    const message = page.locator('section[data-role="user"]').filter({
      has: page.locator('[data-triage-turn="' + turn + '"]'),
    });
    const source = message.locator("pre");
    await source.scrollIntoViewIfNeeded();
    await source.waitFor();
    const text = await source.innerText();
    const position = Number(await message.locator("[data-triage-turn]").getAttribute("data-triage-turn"));
    located.push(position);
    return { text, turn: position };
  }
  const revision = await locate(7);
  const original = await locate(2);
  assert.match(original.text, /三张/);
  const [quantity, hold] = revision.text.replace(/^改成/, "").replace(/。$/, "").split("，");
  const facts = { goal: original.text.split("，")[0], quantity, hold };

  // A blank, offline notepad. No chat composer, model, tool or network target.
  const scratch = await page.context().newPage();
  try {
    await scratch.setContent(roles.map(role => '<input aria-label="' + role + '" />').join(""));
    await scratch.evaluate(() => {
      document.addEventListener("input", () => {
        document.documentElement.dataset.reentries = String(Number(document.documentElement.dataset.reentries ?? 0) + 1);
      });
    });
    const field = (role: Role) => scratch.getByRole("textbox", { name: role });
    for (const role of roles) await field(role).fill(facts[role] ?? "");
    const [goal, count, limit] = await Promise.all(roles.map(role => field(role).inputValue()));
    const answer = {
      goal: { turn: original.turn, text: goal },
      quantity: { turn: revision.turn, text: count },
      hold: { turn: revision.turn, text: limit },
    };
    return measure(answer, located, await entries(scratch) + await entries(page));
  } finally {
    await scratch.close();
  }
}

async function restoredVisit(page: Page) {
  const located: number[] = [];
  await page.locator("[data-triage-open]").click();
  await page.locator("[data-triage-restore]").click();
  await page.locator("[data-triage-resumed]").filter({ hasText: "独立查询" }).waitFor();
  const anchor = await page.locator("[data-triage-origin] summary").innerText();
  located.push(Number(anchor.match(/轮次\s*(\d+)/)?.[1]));
  assert.equal(await page.locator("[data-triage-symptom]").inputValue(), "revision");
  await page.locator('[data-triage-page="draft"]').click();
  await page.locator('[data-triage-draft-line="goal"]').waitFor();
  const answer = {} as Answer;
  for (const role of roles) {
    const line = page.locator('[data-triage-draft-line="' + role + '"]');
    const present = await line.count() === 1;
    answer[role] = {
      turn: present ? Number(await line.locator("[data-triage-draft-source]").getAttribute("data-triage-draft-source")) : 0,
      text: present ? (await line.locator("span").innerText()).split(" · ").at(-1) ?? "" : "",
    };
  }
  return measure(answer, located, await entries(page));
}

function measure(answer: Answer, located: number[], repeatedEntries: number) {
  return {
    answer,
    metrics: {
      locations: located.length, located, repeatedEntries,
      missedRestrictions: Number(answer.hold.text !== expected.hold.text),
      wrongBranch: Number(located[0] !== 7 || roles.some(role => answer[role].turn !== expected[role].turn)),
    },
  };
}

test("9.239 · 48 · scripted local revisit with identical turn, branch and answer", async t => {
  const browser = await engine.launch();
  t.after(() => browser.close());
  const context = await browser.newContext({ locale: "zh-CN", serviceWorkers: "block" });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.name));
  const calls = await openSession(page, "zh-CN");
  await stageBookmark(page);
  assert.deepEqual(calls, []);
  await restart(page);
  const manual = await manualVisit(page);
  assert.deepEqual(calls, []);
  await restart(page);
  const restored = await restoredVisit(page);
  console.log(JSON.stringify({
    case: "triage-48", browser: engine.name(), locale: "zh-CN", scripted: true,
    setup: { initialMarks: roles.length, includedInVisit: false },
    manual: manual.metrics, restored: restored.metrics, blockedRequests: calls.length,
  }));
  assert.deepEqual(calls, []);
  assert.deepEqual(errors, []);
  for (const visit of [manual, restored]) {
    assert.deepEqual(visit.answer, expected);
    assert.equal(visit.metrics.wrongBranch, 0);
    assert.equal(visit.metrics.missedRestrictions, 0);
  }
  assert.deepEqual(manual.metrics.located, [7, 2]);
  assert.deepEqual(restored.metrics.located, [7]);
  assert.equal(manual.metrics.repeatedEntries, roles.length);
  assert.equal(restored.metrics.repeatedEntries, 0);
});
