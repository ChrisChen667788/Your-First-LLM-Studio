import assert from "node:assert/strict";
import test from "node:test";
import { chromium, webkit, type Page } from "playwright";
import { readSlot, slotKey } from "@/features/agent/excerpt-book";
import { excerptWords } from "@/features/agent/excerpt-words";
import { marker, session } from "./fixtures/basis-session";
import { openSession } from "./fixtures/triage-session";

const locale = "en";
const words = excerptWords(locale);
const answer = "0012 " + marker + " pending";
const filename = marker + "-replies.json";
type Desk = ReturnType<typeof session>;
type Variant = "original" | "changed" | "otherOccurrence";

// Both occurrences render identically. Recovery must check the selected span as
// well as the underlying file, including changes to the original user request.
async function pair(w: Desk, variant: Variant = "original") {
  for (const side of ["a", "b"]) {
    const question = side === "b" && variant === "changed" ? "Updated terms" : "Original terms";
    const messages = [
      { role: "user", content: marker + " " + question },
      { role: "assistant", model: "fixture-" + side, content: answer + "\n" + answer },
    ];
    await w.enter("ex-add=" + side);
    await w.get("ex-file").setInputFiles({
      name: filename,
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify({ messages })),
    });
    await w.value("ex-phase", "first");
    await w.space("ex-adopted");
    const offset = side === "b" && variant === "otherOccurrence" ? answer.length + 1 : 0;
    await w
      .get("ex-text")
      .evaluate((el: HTMLTextAreaElement, span) => el.setSelectionRange(span.start, span.end), {
        start: offset,
        end: offset + answer.length,
      });
    await w.enter("ex-slice");
    assert.equal(await w.get("ex-consent").isChecked(), false);
    await w.space("ex-consent");
    await w.enter("ex-apply");
    assert.equal(await w.get("ex-delivery=" + side).innerText(), answer);
  }
  await w.get("ex-clue=key").fill("0012");
  await w.value("ex-relation", "copies");
}

async function book(w: Desk) {
  if (!(await w.get("ex-book").evaluate((el: HTMLDetailsElement) => el.open))) await w.details("ex-book");
}

async function restore(w: Desk, expected: string) {
  await book(w);
  await w.enter("ex-restore");
  await w.get("ex-notice").filter({ hasText: expected }).waitFor();
}

const saved = (page: Page) => page.evaluate((key) => localStorage.getItem(key), slotKey);

test(
  "9.378 · 42–43 · two real tabs, stale writes, undo and exact-scope recovery",
  { timeout: 180000 },
  async (t) => {
    const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
    t.after(() => browser.close());
    const context = await browser.newContext({ locale, serviceWorkers: "block", reducedMotion: "reduce" });
    context.setDefaultTimeout(18000);
    const failures: string[][] = [];
    async function open() {
      const page = await context.newPage();
      const w = session(page);
      const errors = await openSession(page, locale);
      failures.push(errors, w.send);
      await w.enter("lc-launch");
      await w.enter("ex-open");
      await w.get("ex-add=a").waitFor();
      assert.equal(await w.get("ex-card").count(), 0);
      assert.doesNotMatch(await w.get("ex-desk").innerText(), new RegExp(marker));
      return { page, w };
    }

    const left = await open();
    const right = await open();
    const a = left.w,
      b = right.w;
    await pair(a);
    await pair(b);
    await b.value("ex-relation", "distinct");
    await b.space("ex-verify");
    await b.enter('lc-skip="0"');
    await a.enter('lc-accept="0"');
    await a.value('ex-mark="0"', "wrong");

    // A replacement requires a new grant. Undo and cancel must leave the
    // authorized passage, the local verdict and the original pairing intact.
    await a.enter("ex-edit=b");
    await a.details("xc-panel");
    const supplement = answer + " · extended";
    await a.get("xc-text").fill(supplement);
    await a.enter("xc-read");
    await a.value("xc-turn", "0");
    await a.space("xc-same");
    await a.value("xc-mode", "copy");
    await a.space("xc-confirm");
    await a.enter("xc-replace");
    assert.equal(await a.get("ex-preview").locator("pre").innerText(), supplement);
    await a.enter("ex-replace");
    await a.enter("ex-undo");
    assert.equal(await a.get("ex-apply").isDisabled(), true);
    assert.equal(await a.get("ex-undo").count(), 0);
    await a.enter("ex-cancel");
    assert.equal(await a.get("ex-delivery=b").innerText(), answer);
    assert.equal(await a.get('ex-mark="0"').inputValue(), "wrong");
    assert.equal(await a.get("ex-relation").inputValue(), "copies");
    await a.space("ex-verify");
    await a.value("ex-reason=b", "unneeded");
    await book(a);
    await a.enter("ex-save");
    await a.get("ex-notice").filter({ hasText: words.c.saved }).waitFor();
    const original = await saved(left.page);
    const checkpoint = readSlot(original);
    assert.equal(checkpoint?.relation, "copies");
    assert.deepEqual(checkpoint.b?.yes, [0]);
    const storage = await left.page.evaluate(() => JSON.stringify([localStorage, sessionStorage]));
    assert.ok(!storage.includes(marker) && !storage.includes("Original terms"));

    await b.get("ex-conflict").filter({ hasText: words.parallel }).waitFor();
    assert.ok((await b.get("ex-difference").innerText()).includes(words.distinct + " → " + words.copies));
    assert.ok(await b.get("ex-save").isDisabled());
    await b.enter("ex-dismiss");
    assert.equal(await b.get("ex-relation").inputValue(), "distinct");
    assert.ok(await b.get("ex-verify").isChecked());
    assert.equal(await b.get("lc-count=skipped").innerText(), "1");
    assert.equal(await b.get("ex-delivery=b").innerText(), answer);
    // Dismissing a notice does not authorize a stale overwrite.
    await book(b);
    await b.enter("ex-save");
    await b.get("ex-conflict").waitFor();
    assert.equal(await saved(right.page), original);
    await restore(b, words.mismatch);
    assert.equal(await b.get("lc-count=skipped").innerText(), "1");
    await b.enter("ex-dismiss");
    await b.value("ex-relation", "copies");
    await restore(b, words.c.accepted);
    assert.equal(await b.get("lc-count=accepted").innerText(), "1");
    assert.equal(await b.get("lc-count=skipped").innerText(), "0");
    assert.equal(await b.get('ex-mark="0"').inputValue(), "");
    await left.page.close();
    await right.page.close();

    const reopened = await open();
    const r = reopened.w;
    for (const variant of ["changed", "otherOccurrence"] as const) {
      await pair(r, variant);
      await restore(r, words.mismatch);
      assert.equal(await r.get("lc-count=accepted").innerText(), "0");
      assert.equal(await saved(reopened.page), original);
      await r.enter("ex-close");
      await r.enter("ex-open");
    }
    await pair(r);
    await r.space("ex-verify");
    await restore(r, words.c.accepted);
    await reopened.page.locator("[data-ex-queue=b]:focus").waitFor();
    assert.equal(await r.get("lc-count=accepted").innerText(), "1");
    assert.equal(await r.get("ex-verify").isChecked(), false);
    assert.equal(await r.get("ex-reason=b").inputValue(), "unknown");
    assert.equal(await r.get('ex-mark="0"').inputValue(), "");

    // Real cross-tab revocation must leave the other source usable.
    const peer = await open();
    await pair(peer.w);
    await r.enter("ex-revoke=b");
    await peer.w.get("ex-add=b").waitFor();
    for (const w of [r, peer.w]) {
      assert.equal(await w.get("ex-delivery=a").innerText(), answer);
      assert.equal(await w.get("ex-card=b").count(), 0);
      assert.equal(await w.get("lc-review").count(), 0);
    }
    await reopened.page.waitForFunction(
      (key) => !JSON.parse(localStorage.getItem(key) ?? "null")?.b,
      slotKey,
    );
    const remaining = readSlot(await saved(reopened.page));
    assert.deepEqual(remaining?.a, checkpoint.a);
    assert.equal(remaining?.relation, "unknown");
    await r.enter("ex-clear");
    await peer.w.get("ex-add=a").waitFor();
    await reopened.page.waitForFunction((key) => localStorage.getItem(key) === null, slotKey);
    assert.deepEqual(failures.flat(), []);
  },
);
