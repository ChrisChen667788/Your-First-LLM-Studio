import test from "node:test";
import assert from "node:assert/strict";
import { chromium, webkit, type Page } from "playwright";
import { queryExample } from "@/features/agent/triage-cause-demo";
import { APP_LOCALES } from "@/lib/i18n";
import { ticketWords } from "@/features/agent/triage-intent";
import { triageText } from "@/features/agent/triage-text";
import { storageName, readNotes } from "@/features/agent/triage-notes";
import { openSession } from "./fixtures/triage-session";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

function controls(p: Page) {
  const get = (k: string) => p.locator("[data-" + k + "]:visible");
  const key = (k: string) => get(k).press("Enter");
  const open = (k: string) => get(k).locator(":scope > summary").press("Enter");
  const page = (k: string) => key("triage-page=" + k);
  const focus = (k: string) => p.locator("[data-" + k + "]:focus").waitFor();
  const save = async (next: string) => {
    await get("triage-next").selectOption(next);
    await key("triage-save");
  };
  const resume = async () => {
    await key("triage-open");
    await key("triage-restore");
    await get("triage-resumed").waitFor();
  };
  return { get, key, open, page, focus, save, resume };
}

test("9.239 · keyboard investigation, conflict and next-day recovery", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const localized = new Set<string>();
  for (const locale of APP_LOCALES)
    await t.test(locale, { timeout: 120000 }, async (run) => {
      const context = await browser.newContext({
        locale,
        viewport: { width: 320, height: 920 },
        reducedMotion: "reduce",
        serviceWorkers: "block",
        colorScheme: ["ko", "ja"].includes(locale) ? "dark" : "light",
      });
      run.after(() => context.close());
      context.setDefaultTimeout(9000);
      const p = await context.newPage();
      const blocked = await openSession(p, locale);
      const { get, key, page, focus, save, resume, open } = controls(p);
      const w = ticketWords(locale),
        c = triageText(locale);
      const panel = (k: string) => checkAnalysisPanel(get(k), locale + "-" + k);
      localized.add(await get("triage-open").innerText());
      const turn = 'triage-turn="7"';
      await key(turn);
      assert.equal(await get("triage-step").inputValue(), "1");
      await open("triage-split-menu");
      await key("triage-split");
      await key("triage-unsplit");
      assert.equal(await get("triage-step").inputValue(), "1");
      await key("triage-close");
      await focus(turn);
      await key("triage-open");
      await key("triage-demo");
      assert.equal(await get("intent-current=quantity").innerText(), w.two);
      await get("triage-branch").selectOption("alternate");
      assert.equal(await get("intent-current=quantity").innerText(), w.three);
      await get("triage-branch").selectOption("unknown");
      await page("draft");
      assert.ok(await get("triage-draft-preview").isDisabled());
      await get("triage-branch").selectOption("main");
      await page("intent");
      await key("intent-withdraw=quantity");
      await key('intent-confirm="7"');
      assert.equal(await get("intent-current=hold").innerText(), w.hold);
      await open("intent-comparison");
      await get("intent-evidence").selectOption("gap");
      await get("intent-loss=range").first().waitFor();
      await get("intent-evidence").selectOption("full");
      await get("intent-loss=exact").first().waitFor();
      await open("intent-budget");
      await get("intent-window").fill("50");
      await get("intent-overflow").first().waitFor();
      await panel("triage-intent");
      await page("cause");
      await open("cause-explanations");
      await get("cause=send").waitFor();
      await key("cause-demo-more");
      await get("cause-incomplete").waitFor();
      await key("triage-query-demo");
      await get("triage-result=confirmed").waitFor();
      await panel("triage-causes");
      await page("draft");
      await key("triage-draft-preview");
      await focus("triage-draft-confirm");
      await p.keyboard.press("Escape");
      await focus("triage-draft-preview");
      await key("triage-draft-preview");
      await focus("triage-draft-confirm");
      await p.keyboard.press("Enter");
      await focus("triage-draft-editor");
      const editor = get("triage-draft-editor");
      const draft = await editor.inputValue();
      assert.ok(draft.includes(w.two) && draft.includes(w.hold) && !draft.includes(w.three));
      await editor.fill(draft + "\n\n+127");
      await panel("triage-draft");
      await key("triage-draft-undo");
      await focus("triage-draft-undo-confirm");
      await p.keyboard.press("Enter");
      assert.ok((await editor.inputValue()).includes("+127"));
      await get('triage-draft-source="7"').first().press("Enter");
      await focus("triage-quote");
      await page("history");
      await save("query");
      await get("triage-notice").filter({ hasText: c.saved }).waitFor();
      const raw = await p.evaluate((k) => localStorage.getItem(k), storageName);
      assert.ok(raw && !raw.includes(w.hold) && !raw.includes("+127"));
      assert.equal(readNotes(raw).length, 1);
      await p.reload({ waitUntil: "networkidle" });
      await resume();
      assert.equal(await get("intent-current=quantity").innerText(), w.two);
      await page("cause");
      await get("triage-result=unknown").waitFor();
      await page("history");
      const other = await context.newPage(),
        blocked2 = await openSession(other, locale);
      const second = controls(other);
      await second.resume();
      await second.page("history");
      await save("compression");
      await get("triage-notice").filter({ hasText: c.saved }).waitFor();
      await second.save("render");
      await second.focus("triage-merge");
      await checkAnalysisPanel(second.get("triage-bookmark"), locale + "-merge");
      await second.key("triage-cancel-merge");
      await second.focus("triage-save");
      await second.key("triage-save");
      await second.key("triage-accept-merge");
      await second.get("triage-notice").filter({ hasText: c.saved }).waitFor();
      const notes = readNotes(await p.evaluate((k) => localStorage.getItem(k), storageName));
      assert.deepEqual(notes[0].next.sort(), ["compression", "render"]);
      await second.key("triage-list");
      await second.key("triage-delete");
      await second.get("triage-delete").waitFor({ state: "detached" });
      await save("host");
      await get("triage-notice").filter({ hasText: c.removed }).waitFor();
      await p.keyboard.press("Escape");
      await focus("triage-open");
      assert.deepEqual([...blocked, ...blocked2], []);
    });
  assert.equal(localized.size, 5);
  await t.test("same title is not identity, withdrawn evidence reopens only execution", async () => {
    const context = await browser.newContext({
      locale: "zh-CN",
      viewport: { width: 1160, height: 900 },
      serviceWorkers: "block",
    });
    try {
      context.setDefaultTimeout(8000);
      const p = await context.newPage();
      const calls = await openSession(p, "zh-CN");
      const { get, key, open, page, save, resume } = controls(p);
      const q = queryExample.replace("OPERATION_ID", "10000000-0000-4000-8000-000000000007");
      async function attach(raw: string) {
        await page("cause");
        await open("cause-files");
        await get("cause-kind").selectOption("query");
        await get("triage-import").setInputFiles({
          name: "query.csv",
          mimeType: "text/csv",
          buffer: Buffer.from(raw),
        });
      }
      await key('triage-turn="7"');
      assert.equal(await get("triage-symptom").inputValue(), "execution");
      await attach(q);
      await get("triage-result=confirmed").waitFor();
      await get("triage-step").selectOption("0");
      await get("triage-step").selectOption("1");
      await get("triage-result=confirmed").waitFor();
      await page("history");
      await key("triage-resolve");
      await save("query");
      await get("triage-notice")
        .filter({ hasText: triageText("zh-CN").saved })
        .waitFor();
      const records = async () => readNotes(await p.evaluate((k) => localStorage.getItem(k), storageName));
      assert.equal((await records())[0].closed, "query");
      const sibling = await context.newPage(),
        guarded = await openSession(sibling, "zh-CN", "same-title");
      const stranger = controls(sibling);
      await stranger.key("triage-open");
      await stranger.key("triage-restore");
      await stranger.get("triage-warning").waitFor();
      assert.equal(await stranger.get("triage-issue").count(), 0);
      await sibling.close();
      await p.reload({ waitUntil: "networkidle" });
      await resume();
      await page("history");
      assert.equal(await get("triage-resolve").getAttribute("aria-pressed"), "true");
      await page("cause");
      await get("triage-result=unknown").waitFor();
      await attach(q + "\n" + q.split("\n")[1].replace("ENTRY_ID", "entry2"));
      await get("triage-result=conflict").waitFor();
      await checkAnalysisPanel(get("triage-dialog"), "receipt-conflict");
      await page("history");
      assert.equal(await get("triage-resolve").getAttribute("aria-pressed"), "false");
      await save("host");
      await get("triage-notice")
        .filter({ hasText: triageText("zh-CN").saved })
        .waitFor();
      assert.equal((await records())[0].closed, undefined);
      assert.deepEqual([...calls, ...guarded], []);
    } finally {
      await context.close();
    }
  });
});
