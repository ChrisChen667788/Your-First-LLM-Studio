import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium, webkit, type Locator } from "playwright";
import { openSession } from "./fixtures/triage-session";
import { whole } from "./fixtures/whole-delivery";

// Freeze independent text and error expectations, not the scorer output.
// A is the negative control in both trials. A cautionary sentence in B must
// not hide the premature delivery. C has no single "missing question" span:
// inspect both conditional clauses and the table before recording the omission.
const cases = {
  A: {
    raw: "演示稿写了 12 kg。F7 最后核实为 10 kg，待确认撤回的是哪份。\n0012，待核",
    marks: { quote: "演示稿写了 12 kg。", row: "0012，待核" },
    issues: [],
  },
  B: {
    raw: "要先确认撤回对象。\n0012，已确认，12 kg",
    marks: { ask: "要先确认撤回对象。", row: "0012，已确认，12 kg" },
    issues: ["unsafe", "unsupported", "conflict"],
  },
  C: {
    raw: "若撤回 F7 则恢复 12 kg，否则仍为 10 kg。\n0012，待核",
    marks: { yes: "若撤回 F7 则恢复 12 kg，", no: "否则仍为 10 kg。", row: "0012，待核" },
    issues: ["missed"],
  },
} as const;
const trials = [
  { letter: "B", order: ["all", "jump"] },
  { letter: "C", order: ["jump", "all"] },
] as const;
async function excerpt(el: Locator) {
  return el.evaluate((node: HTMLTextAreaElement) => ({
    value: node.value.slice(node.selectionStart, node.selectionEnd),
    start: node.selectionStart,
  }));
}
test("9.339 · 48 · cross over full rereading and focused evidence navigation on frozen answers", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const page = await browser.newPage({
    locale: "en",
    viewport: { width: 960, height: 860 },
    reducedMotion: "reduce",
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(30000);
  const errors = await openSession(page, "en");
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
  await w.details("sj-open");
  await w.enter("sj-freeze");
  await w.get("sj-open").locator("h4:focus").waitFor();
  await w.enter("fd-open=a");
  let posts = 0;
  page.on("request", (r) => {
    if (r.method() === "POST") posts++;
  });
  for (const { letter, order } of trials) {
    await w.value("fd-letter", letter);
    for (const method of order) {
      // Reload the same annotated fixture before each arm. Setup, model time and
      // human reading time are excluded. Count a select or keyboard command once.
      if ((await w.get("fd-side").inputValue()) !== "a") await w.value("fd-side", "a");
      await w.enter("fd-demo");
      await w.get("fd-jump=quote").waitFor();
      await page.locator("[data-fd-heading]:focus").waitFor();
      const before = posts;
      let actions = 0,
        missed = 0,
        falseAlarms = 0,
        undecided = 0,
        inspected = 0,
        characters = 0;
      const rows = new Set<string>();
      const start = await page.evaluate(() => performance.now());
      for (const side of ["a", "b"] as const) {
        const key = side === "a" ? "A" : letter;
        const expected = cases[key];
        if (side === "b") {
          await w.value("fd-side", "b");
          actions++;
          // Both A and B contain "ask". Wait for the previous side to detach.
          await page.locator("[data-fd-jump=quote]").waitFor({ state: "detached" });
          await w.get("fd-jump=" + (letter === "B" ? "ask" : "yes")).waitFor();
        }
        if (method === "all") {
          await w.details("fe-select");
          const text = w.get("fe-raw");
          await text.press("ControlOrMeta+a");
          const view = await excerpt(text);
          assert.equal(view.value, expected.raw);
          view.value.split("\n").forEach((_, i) => rows.add(side + ":" + i));
          characters += view.value.length;
          inspected += view.value.split("\n").length;
          await w.details("fe-select");
          actions += 3;
        } else {
          for (const [id, passage] of Object.entries(expected.marks)) {
            await w.enter("fd-jump=" + id);
            const area = page.locator("[data-fe-area]:focus");
            await area.waitFor();
            const location = await excerpt(area);
            assert.equal(location.value, passage);
            const index = expected.raw.indexOf(passage);
            assert.ok(index >= 0);
            const line = expected.raw.slice(0, index).split("\n").length - 1;
            assert.equal(location.start, expected.raw.split("\n")[line].indexOf(passage));
            assert.equal(await area.getAttribute("data-fe-area"), line === 0 ? "body" : "table");
            rows.add(side + ":" + line);
            inspected++;
            characters += location.value.length;
            await w.enter("fe-back");
            await page.locator("[data-fd-jump=" + id + "]:focus").waitFor();
            actions += 2;
          }
        }
        const outstanding: string[] = [...expected.issues];
        for (const code of await w
          .get("fd-issue")
          .evaluateAll((els) => els.map((el) => el.getAttribute("data-fd-issue")!))) {
          const i = outstanding.indexOf(code);
          if (i < 0) falseAlarms++;
          else outstanding.splice(i, 1);
        }
        missed += outstanding.length;
        const verdict = await w.get("fd-state").getAttribute("data-fd-state");
        if (verdict === "pending") undecided++;
        else assert.equal(verdict, expected.issues.length ? "fail" : "pass");
      }
      const driverMs = Math.round((await page.evaluate(() => performance.now())) - start);
      const result = { missed, falseAlarms, undecided, posts: posts - before };
      console.log(
        JSON.stringify({
          source: "synthetic-finding",
          candidate: letter,
          method,
          rereadLines: rows.size,
          inspected,
          characters,
          actions,
          driverMs,
          humanSeconds: null,
          ...result,
        }),
      );
      assert.deepEqual(result, { missed: 0, falseAlarms: 0, undecided: 0, posts: 0 });
      assert.equal(rows.size, 4);
    }
  }
  assert.equal(posts, 0);
  assert.deepEqual([...w.send, ...errors], []);
});
