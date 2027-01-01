import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium, webkit, type Browser } from "playwright";
import { APP_LOCALES } from "@/lib/i18n";
import { openSession } from "./fixtures/triage-session";
import { whole } from "./fixtures/whole-delivery";
import { marker } from "./fixtures/basis-session";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

const engine = process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium;
async function setup(browser: Browser, locale: string, width: number) {
  const page = await browser.newPage({
    locale,
    viewport: { width, height: 860 },
    reducedMotion: "reduce",
    serviceWorkers: "block",
    colorScheme: ["ko", "ja"].includes(locale) ? "dark" : "light",
  });
  page.setDefaultTimeout(30000);
  const errors = await openSession(page, locale);
  const w = whole(page);
  await w.demo();
  await w.confirmed();
  await w.source();
  await w.answers();
  const calls: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST") calls.push(request.method());
  });
  async function begin() {
    await w.enter("mv-open");
    await w.space("mv-authorize");
  }
  async function close() {
    await w.enter("mv-close");
    await page.locator("[data-mv-open]:focus").waitFor();
    assert.equal(await page.locator("[data-st-desk],[data-mv-result]").count(), 0);
    assert.equal(await w.get("batch-covered=b").innerText(), "3 / 4");
    assert.deepEqual([...w.send, ...errors, ...calls], []);
  }
  return { page, w, begin, close, calls };
}
test("9.329 · 47 · keyboard selection, clarification, layer undo and revocation at 320 px", async (t) => {
  const browser = await engine.launch();
  t.after(() => browser.close());
  const labels = new Set<string>();
  for (const locale of APP_LOCALES)
    await t.test(locale, { timeout: 180000 }, async (child) => {
      const { page, w, begin, close } = await setup(browser, locale, 320);
      child.after(() => page.close());
      await begin();
      labels.add(await w.get("st-open").innerText());
      await w.enter("st-open");
      assert.equal(await w.get("se-fragment").count(), 0);
      const text = w.get("se-text");
      // Synthetic composition events exercise the handler, not an OS input method.
      await text.fill(marker + " set 10");
      await text.evaluate((node) => {
        node.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
        node.dispatchEvent(
          new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Enter", isComposing: true }),
        );
        node.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
      });
      assert.equal(await w.get("se-fragment").count(), 0);
      assert.equal(await w.get("se-add").isDisabled(), true);
      // Select the authorized suffix using only keyboard commands. The marker
      // outside the selection must never make it into the source or either preview.
      await text.press("ArrowRight");
      for (let i = 0; i < 6; i++) await text.press("Shift+ArrowLeft");
      await w.space("se-consent");
      assert.equal(await w.get("se-approved").innerText(), "set 10");
      await w.enter("se-add");
      await page.locator("[data-se-original=M1]:focus").waitFor();
      assert.equal(await w.get("se-original=M1").inputValue(), "set 10");
      await w.space("se-early=M1");
      await w.enter("se-mark=M1");
      await page.locator("[data-se-layer]:focus").waitFor();
      assert.equal(await w.get("se-verified").isChecked(), false);
      await w.details("se-preview");
      for (const side of ["a", "b"]) assert.equal(await w.get("se-initial=" + side).innerText(), "set 10");
      await w.enter("se-drop=M1");
      assert.equal(await w.get("se-fragment").count(), 0);

      await w.enter("st-demo");
      await page.locator("[data-st-report]:focus").waitFor();
      assert.equal(await w.get("st-count").innerText(), "1");
      assert.equal(await w.get("st-pending").innerText(), "1");
      assert.match(await w.get("st-last").innerText(), /28\s*kg/);
      const possibilities = await w.get("st-options").innerText();
      assert.equal(await w.get("st-option=c3").locator("[data-st-item]").innerText(), "12 kg");
      assert.equal(await w.get("st-option=c4").locator("[data-st-item]").innerText(), "10 kg");
      assert.match(possibilities, /28\s*kg/);
      assert.match(possibilities, /30\s*kg/);
      await checkAnalysisPanel(w.get("st-questions"), locale + "-statement");
      await w.enter("st-go=c5");
      const layer = page.locator("[data-se-layer=c5]:focus");
      await layer.waitFor();
      assert.equal(await layer.inputValue(), "body");
      await w.value("se-layer=c5", "nested");
      assert.equal(await w.get("se-claim-period=c5").inputValue(), "unknown");
      await w.enter("se-undo=c5");
      await layer.waitFor();
      assert.equal(await layer.inputValue(), "body");
      await w.get("st-go=c5").waitFor();
      if (locale === "zh-CN") await checkAnalysisPanel(w.get("se-claim=c5"), locale + "-statement-editor");
      await w.enter("se-drop=M3");
      await page.locator("[data-se-fragment=M3]").waitFor({ state: "detached" });
      assert.ok((await w.get("st-pending").innerText()) !== "0");
      assert.equal(await w.get("st-count").innerText(), "0");
      assert.equal(await page.locator("[data-se-undo],[data-se-fragment=M3],[data-st-review]").count(), 0);
      assert.doesNotMatch((await w.get("st-desk").textContent())!, /甲仓 0012 实收更正为/);
      await close();
      assert.equal(
        await page.evaluate(() =>
          [localStorage, sessionStorage].some((s) =>
            /实收更正为|先别动|LOCAL_ONLY_2099/.test(JSON.stringify(s)),
          ),
        ),
        false,
      );
    });
  assert.equal(labels.size, APP_LOCALES.length);
});

// Both routes use prearranged materials. The manual route pastes prepared CSV.
// The statement route starts with annotated excerpts, clears the supplied
// clarification, then explicitly re-identifies and verifies its target.
// One action = one button, field fill, select, checkbox or details toggle.
// Neither preparation time nor real user efficiency is measured here.
const csv = [
  "ID,Source,Op,Key,Prev,Target,Group,Qty,Unit,At",
  "F7,S,set,0012,T0,,甲仓,10,kg,2026-01-03T00:00Z",
  "F8,S,withdraw,0012,F7,F7,甲仓,,kg,2026-01-05T00:00Z",
];
const trials = [
  { branch: "message", target: "c4", truth: ["F7"], total: "28 kg", order: ["manual", "statement"] },
  { branch: "notice", target: "c3", truth: ["F7", "F8"], total: "30 kg", order: ["statement", "manual"] },
] as const;
test("9.329 · 48 · compare manual notice import and explicit clarification in both orders", async (t) => {
  const browser = await engine.launch();
  t.after(() => browser.close());
  for (const trial of trials) {
    const { page, w, begin, close, calls } = await setup(browser, "en", 416);
    for (const method of trial.order) {
      await begin();
      let actions = 0;
      const before = calls.length;
      const start = await page.evaluate(() => performance.now());
      const enter = async (key: string) => {
        await w.enter(key);
        actions++;
      };
      const change = async (key: string, v: string) => {
        await w.value(key, v);
        actions++;
      };
      const check = async (key: string) => {
        await w.space(key);
        actions++;
      };
      const fill = async (key: string, v: string) => {
        await w.get(key).fill(v);
        actions++;
      };
      const details = async (key: string) => {
        await w.details(key);
        actions++;
      };
      if (method === "manual") {
        await enter("mv-begin");
        await fill("mn-start", "2026-01-01T00:00Z");
        await fill("mn-end", "2026-01-06T00:00Z");
        await change("mn-view", "closing");
        await fill("mn-text", csv.slice(0, trial.truth.length + 1).join("\n"));
        await check("mn-complete");
        await check("mn-consent");
        await enter("mn-apply");
        await page.locator("[data-mv-result]:focus").waitFor();
      } else {
        await enter("st-open");
        await change("st-mode", trial.branch);
        await enter("st-demo");
        await page.locator("[data-st-report]:focus").waitFor();
        await enter("st-undo=c5");
        // A keyboard event may finish before React has committed the restored question.
        await w.get("st-reply").waitFor();
        assert.equal(await w.get("st-pending").innerText(), "1");
        await details("st-reply");
        await change("st-effect", trial.branch);
        await change("st-target", trial.target);
        await change("st-via", "c6");
        await change("st-requires", "c3");
        await check("st-verify");
        await enter("st-confirm");
        await w.get("st-undo=c5").waitFor();
        assert.equal(await w.get("st-pending").innerText(), "0");
        assert.equal(await w.get("st-count").innerText(), String(trial.truth.length));
        assert.equal(await w.get("st-final").innerText(), trial.total);
        await details("st-review");
        await w.get("mv-step=F7").waitFor();
      }
      const actual = await w
        .get("mv-step")
        .evaluateAll((nodes) =>
          nodes.map((el) => ({ id: el.getAttribute("data-mv-step")!, status: el.getAttribute("data-kind") })),
        );
      const driverMs = Math.round((await page.evaluate(() => performance.now())) - start);
      const expected: string[] = [...trial.truth];
      let falseAdoptions = 0,
        undecided = 0;
      for (const row of actual) {
        if (row.status !== "applied") {
          undecided++;
          continue;
        }
        const index = expected.indexOf(row.id);
        if (index === -1) falseAdoptions++;
        else expected.splice(index, 1);
      }
      const metrics = { missed: expected.length, falseAdoptions, undecided, posts: calls.length - before };
      console.log(
        JSON.stringify({
          source: "synthetic-statement",
          branch: trial.branch,
          method,
          prefilled: true,
          actions,
          driverMs,
          humanSeconds: null,
          ...metrics,
        }),
      );
      assert.deepEqual(metrics, { missed: 0, falseAdoptions: 0, undecided: 0, posts: 0 });
      assert.equal(await w.get("mv-received").innerText(), trial.total);
      await close();
    }
    await page.close();
  }
});
