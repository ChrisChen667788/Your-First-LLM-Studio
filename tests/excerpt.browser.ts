import assert from "node:assert/strict";
import test from "node:test";
import { chromium, webkit } from "playwright";
import { APP_LOCALES } from "@/lib/i18n";
import { openSession } from "./fixtures/triage-session";
import { marker, session } from "./fixtures/basis-session";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

const first = "0012 甲仓 待核";
const header = "ID,Group,Qty,Unit,Status";
const correct = "0012,甲仓,10,kg,已确认";
const rows = [
  "0012,乙仓,10,kg,待核",
  ...Array.from({ length: 20 }, (_, i) => 2010 + i + ",丙仓,1,kg,待核"),
  correct,
].join("\n");
const explanation = "说明仍写着甲仓待核";
const full = [marker, header, marker, rows, explanation, marker].join("\n");
const data = {
  name: "saved-" + marker + ".json",
  mimeType: "application/json",
  buffer: Buffer.from(
    JSON.stringify({
      messages: [
        { role: "user", content: marker },
        { role: "assistant", model: "A", id: "r1", content: first },
        { role: "assistant", model: "B", id: "r2", content: full.replaceAll("\n", "\r\n") },
        { role: "assistant", model: "C", id: "r3", content: "", reasoning_content: marker },
      ],
    }),
  ),
};
test("9.379 · 01–13,25–35,41,44–47 · scoped replies, long table and revoked ranges", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const names = new Set<string>();
  for (const locale of APP_LOCALES)
    await t.test(locale, { timeout: 180000 }, async (child) => {
      const page = await browser.newPage({
        locale,
        serviceWorkers: "block",
        reducedMotion: "reduce",
        viewport: { width: 1440, height: 970 },
        colorScheme: ["ko", "ja"].includes(locale) ? "dark" : "light",
      });
      child.after(() => page.close());
      page.setDefaultTimeout(12000);
      const errors = await openSession(page, locale),
        w = session(page),
        panel = w.get("ex-desk");
      const requests: string[] = [];
      page.on("request", (r) => {
        if (r.method() === "GET") return;
        // The parent workspace autosaves the fixture session independently of this desk.
        if (
          r.method() === "PUT" &&
          new URL(r.url()).pathname === "/api/agent/sessions" &&
          ![marker, first, correct, explanation, "studio.excerpt"].some((v) => r.postData()?.includes(v))
        )
          return;
        requests.push(r.method());
      });
      await w.enter("lc-launch");
      await w.enter("ex-open");
      await page.locator("[data-ex-title]:focus").waitFor();
      names.add(await w.get("ex-title").innerText());
      await w.enter("ex-add=a");
      await w.get("ex-file").setInputFiles(data);
      await w.get("ex-attempt").waitFor();
      assert.equal(await w.get("ex-text").count(), 0);
      await w.value("ex-attempt", "2");
      await w.get("ex-empty").waitFor();
      assert.equal(await w.get("ex-consent").isDisabled(), true);
      assert.ok(!(await panel.innerText()).includes(marker));
      await w.enter("ex-cancel");
      await page.locator("[data-ex-add=a]:focus").waitFor();
      await w.enter("ex-add=a");
      assert.equal(await w.get("ex-attempt").count(), 0);
      await w.get("ex-file").setInputFiles(data);
      await w.value("ex-attempt", "0");
      await w.value("ex-phase", "first");
      // Select a whole short reply without pointer input. Long-table offsets below
      // use the browser range API to target a specific physical occurrence.
      await w.get("ex-text").press("ControlOrMeta+a");
      await w.enter("ex-slice");
      await w.space("ex-adopted");
      await w.space("ex-consent");
      await w.enter("ex-apply");
      assert.equal(await w.get("ex-delivery=a").innerText(), first);
      await w.enter("ex-add=b");
      await w.enter("ex-reuse");
      await w.value("ex-attempt", "1");
      await w.value("ex-phase", "first");
      await w.value("ex-kind", "table");
      const field = w.get("ex-text");
      assert.equal(await w.get("ex-quick").count(), 0);
      assert.equal(await field.inputValue(), full);
      const select = async (zone: string, text: string) => {
        await w.value("ex-zone", zone);
        await field.evaluate((e: HTMLTextAreaElement, v) => {
          const i = e.value.indexOf(v);
          e.setSelectionRange(i, i + v.length);
        }, text);
        await w.enter("ex-slice");
        await w.enter("ex-jump=" + zone);
        assert.equal(
          await field.evaluate((e: HTMLTextAreaElement) => e.value.slice(e.selectionStart, e.selectionEnd)),
          text,
        );
      };
      await select("answer", rows);
      await select("header", header);
      await select("reason", explanation);
      await w.space("ex-adopted");
      await w.space("ex-consent");
      await page.setViewportSize({ width: 320, height: 880 });
      await checkAnalysisPanel(panel, locale + "-picker-narrow");
      await w.enter("ex-apply");
      await w.get("ex-clue=key").fill("0012");
      await w.get("ex-clue=group").fill("甲仓");
      await w.value("ex-relation", "distinct");
      await w.space("ex-verify");
      await w.value("ex-reason=b", "outdated");
      await w.get("ex-need=reason").waitFor();
      await w.details("lc-mapping");
      await w.enter("lc-map");
      await w.details("lc-mapping");
      await w.enter("ex-expand=b");
      assert.equal(await w.get("ex-delivery=b").textContent(), header + "\n" + rows);
      assert.ok(!(await panel.innerText()).includes(marker));
      await w.enter("ex-expand=b");
      await page.locator("[data-ex-expand=b]:focus").waitFor();
      await w.enter('lc-jump="0"');
      const area = page.locator("[data-lc-area]:focus");
      assert.equal(
        await area.evaluate((e: HTMLTextAreaElement) => e.value.slice(e.selectionStart, e.selectionEnd)),
        correct,
      );
      await area.press("Escape");
      await page.locator('[data-lc-jump="0"]:focus').waitFor();
      await w.enter('lc-accept="0"');
      await w.value('ex-mark="0"', "forbidden");
      await w.get("ex-need=risk").waitFor();
      await checkAnalysisPanel(panel, locale + "-excerpt-narrow");
      await page.setViewportSize({ width: 1440, height: 970 });
      await checkAnalysisPanel(panel, locale + "-excerpt");
      await w.details("ex-share");
      await w.space("ex-include");
      const value = await w.get("ex-json").innerText();
      const actual = decodeURIComponent((await w.get("ex-download").getAttribute("href"))!.split(",")[1]);
      assert.equal(actual, value);
      assert.ok(JSON.parse(value).gaps.includes("risk"));
      assert.doesNotMatch(value, /甲仓|0012|LOCAL_ONLY|saved-/);
      await w.enter("ex-edit=b");
      await w.enter("ex-cancel");
      await page.locator("[data-ex-edit=b]:focus").waitFor();
      await w.enter("ex-reason-drop=b");
      assert.equal(await w.get("ex-reason=b").inputValue(), "unknown");
      assert.equal(await w.get('ex-mark="0"').inputValue(), "forbidden");
      await w.enter("ex-revoke=b");
      await page.locator("[data-ex-add=b]:focus").waitFor();
      assert.equal(await w.get("ex-card=b").count(), 0);
      assert.equal(await w.get("ex-delivery=a").innerText(), first);
      assert.ok(!(await panel.innerText()).includes(correct));
      await w.enter("ex-clear");
      assert.equal(await w.get("ex-download").count(), 0);
      await w.enter("ex-close");
      await page.locator("[data-ex-open]:focus").waitFor();
      assert.deepEqual(w.send, []);
      assert.deepEqual(requests, []);
      assert.deepEqual(errors, []);
    });
  assert.equal(names.size, APP_LOCALES.length);
});
