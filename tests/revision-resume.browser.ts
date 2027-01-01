import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { chromium, webkit, type Page } from "playwright";
import { openSession } from "./fixtures/triage-session";
import { session, table, marker } from "./fixtures/basis-session";
import { whole, sourcePages } from "./fixtures/whole-delivery";
import type { Book } from "@/features/agent/workload-book";

// Synthetic materials in the personal workflow, using two tabs in the same
// disposable profile. Never read a real user's data or start inference.
const first = "private-version-117: 21 kg";
const sent = "private-version-117: 12 kg";
const alternative = "private-version-117: 10 kg";
const privateTerms = /private-version|private-chat|private-reply|fixture-setup|fixture-sensitive|source-name/;
const active = (page: Page) => {
  const get = (key: string) => page.locator("[data-" + key + "]:visible");
  const enter = (key: string) => get(key).press("Enter");
  const details = (key: string) => get(key).locator(":scope > summary").press("Enter");
  const reason = () => get('rv-reason="0"');
  const journal = async () => {
    const list = await page.evaluate(() =>
      Object.entries(localStorage).filter(
        ([key]) => key.startsWith("first-llm-studio:workload:") && key.endsWith(":journal"),
      ),
    );
    assert.equal(list.length, 1);
    assert.doesNotMatch(JSON.stringify(list), privateTerms);
    return JSON.parse(list[0][1]) as Book;
  };
  async function open(firstVisit = false) {
    await enter("cross-open=direct");
    await details("work-task=routine");
    await get("work-name=routine").fill("fixture-sensitive-task");
    await get("work-low=routine").fill("2");
    await get("work-high=routine").fill("2");
    await get("cross-candidate").fill("fixture-setup-B");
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
    if (firstVisit) {
      await get("adopt").selectOption("all");
      await get("adopt-check").press("Space");
      await page.locator("[data-adopt-save]:enabled").waitFor();
      await enter("adopt-save");
    }
    await get("saved-plan=all").waitFor();
    await enter("use-open=personal");
    await get("use-entry").waitFor();
    if (firstVisit) {
      await get("use-field=result").selectOption("planned");
      await get("use-field=attempt").selectOption("tried");
      await details("use-costs");
      await get("use-amount=human").fill("17");
      await enter("use-save");
    }
    await enter("review-open");
    await get("rv-desk").waitFor();
  }
  async function add(text: string, kind = "draft", parent?: number) {
    await enter("rv-add");
    await get("rv-kind").selectOption(kind);
    await get("rv-order").selectOption("known");
    if (parent !== undefined) await get("rv-parent").selectOption({ index: parent });
    await get("rv-text").fill(text);
    await enter("rv-confirm");
    await reason().selectOption("checked");
  }
  async function recover(text: string, wrong?: string) {
    await enter("rv-add");
    assert.equal(await get("rv-text").inputValue(), "");
    assert.equal(await get("rv-kind").count(), 0);
    if (wrong) {
      await get("rv-text").fill(wrong);
      await enter("rv-confirm");
      await get("rv-input").getByRole("alert").waitFor();
      assert.equal(await reason().count(), 0);
    }
    await get("rv-text").fill(text);
    await enter("rv-confirm");
    await get("rv-add").waitFor();
  }
  async function save() {
    await get("use-persisted=false").waitFor();
    await enter("rv-save");
    await get("use-persisted=true").waitFor();
  }
  return { get, enter, details, open, add, save, recover, journal, reason };
};

test("9.288 · 41–45 · restore one branch, reject a stale write, share only bands and purge dependent versions", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const context = await browser.newContext({
    locale: "en",
    viewport: { width: 1240, height: 850 },
    serviceWorkers: "block",
    reducedMotion: "reduce",
  });
  context.setDefaultTimeout(15000);
  const page = await context.newPage();
  const errors = await openSession(page, "en");
  const a = active(page);
  await a.open(true);
  await a.add(first);

  // Record a concrete reply while keeping all file content out of the journal.
  await a.details("rev-origin");
  await a.get("origin-file").setInputFiles({
    name: "source-name.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        model: "header",
        messages: [
          { role: "user", content: "private-chat" },
          { role: "assistant", content: "private-reply", status: "late", model: "M" },
          { role: "assistant", content: "other", status: "regenerated", model: "N" },
        ],
      }),
    ),
  });
  await a.get('origin-pick="1"').press("Space");
  assert.ok(await a.get("origin-action=preview").isDisabled());
  await a.get('origin-pick="2"').press("Space");
  await a.get("origin-owner").selectOption("planned");
  await a.enter("origin-action=preview");
  await a.enter("origin-action=confirm");
  await a.add(sent, "sent");
  await a.add(alternative, "review", 1);
  await a.enter('rv-node="2"');
  await a.save();
  const baseline = await a.journal();
  const sheet = baseline.sheets![0];
  assert.equal(sheet.drafts.length, 3);
  assert.equal(sheet.drafts[0].origin?.source?.position, 2);
  assert.equal(sheet.head, sheet.drafts[1].id);
  assert.equal(sheet.drafts[2].parent, sheet.drafts[0].id);

  await page.reload({ waitUntil: "networkidle" });
  await a.open();
  assert.doesNotMatch(await a.get("rv-desk").innerText(), /private-version|private-reply/);
  await a.recover(first, sent);
  assert.equal(await a.reason().count(), 0);
  await a.recover(sent, alternative);
  assert.equal(await a.reason().inputValue(), "checked");
  assert.deepEqual(await a.journal(), baseline);

  // The second tab opens the same journal before either saves its edits.
  const other = await context.newPage();
  const secondErrors = await openSession(other, "en");
  const b = active(other);
  await b.open();
  await b.recover(first);
  await b.recover(sent);
  await a.reason().selectOption("style");
  await b.reason().selectOption("new");
  await b.save();
  await a.get("rv-conflict").waitFor();
  assert.match(await a.get("rv-conflict").innerText(), /Review decision/);
  await a.enter("rv-ignore");
  assert.equal(await a.reason().inputValue(), "style");
  await a.enter("rv-save");
  await a.get("rv-conflict").waitFor();
  const disk = await a.journal();
  assert.equal(disk.sheets![0].drafts[1].marks[0].cause, "new");
  assert.equal(await a.reason().inputValue(), "style");

  await b.details("rv-share");
  assert.equal(await b.get("rv-download").count(), 0);
  await b.enter("rv-preview");
  const preview = await b.get("rv-share").locator("pre").innerText();
  const [file] = await Promise.all([other.waitForEvent("download"), b.enter("rv-download")]);
  const json = await readFile(await file.path(), "utf8");
  assert.deepEqual(JSON.parse(json), JSON.parse(preview));
  assert.doesNotMatch(json, privateTerms);
  assert.deepEqual(JSON.parse(json), {
    format: "studio.review.bands.v1",
    sample: false,
    limits: ["selected-only", "not-independent", "no-attribution"],
    work: "suppressed",
    multiple: "suppressed",
    revisions: "suppressed",
    corrections: "suppressed",
  });

  // Leaving the first tab drops all readings, including the unsaved change.
  await a.enter("rv-back");
  await a.get("review-open").waitFor();
  await a.enter("review-open");
  await a.get("rv-desk").waitFor();
  assert.equal(await a.reason().count(), 0);
  assert.doesNotMatch(await a.get("rv-desk").innerText(), /private-version|private-reply/);
  await page.close();

  await b.enter('rv-node="1"');
  await b.enter("rv-revoke");
  assert.match(await b.get("rv-removal").innerText(), /#1.*#2.*#3/);
  assert.deepEqual(await b.journal(), disk);
  await b.enter("rv-purge");
  await b.get("review-open").waitFor();
  const purged = await b.journal();
  assert.deepEqual(purged.history, baseline.history);
  assert.equal(purged.history[0].row.costs.human, 17);
  assert.equal(purged.sheets?.length ?? 0, 0);
  assert.doesNotMatch(JSON.stringify(purged), new RegExp(sheet.drafts[0].digest));
  await b.enter("review-open");
  await b.get("rv-add").waitFor();
  assert.equal(await b.get("rv-node").count(), 0);
  await b.enter("rv-add");
  assert.equal(await b.get("rv-text").inputValue(), "");
  assert.deepEqual([...errors, ...secondErrors], []);
});

test("9.287 · a third candidate gets the approved check but no draft, verdict or model setting", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const page = await browser.newPage({
    locale: "en",
    viewport: { width: 380, height: 820 },
    reducedMotion: "reduce",
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(12000);
  const errors = await openSession(page, "en");
  const a = active(page);
  await a.open(true);
  await a.add(first);
  await a.reason().selectOption("fact");
  await a.details("rev-origin");
  await a.get("origin-owner").selectOption("planned");
  await a.enter("origin-action=preview");
  await a.enter("origin-action=confirm");
  await a.add(sent, "sent");
  await a.reason().selectOption("fact");
  await a.get('rv-issue="0"').selectOption({ index: 1 });
  assert.equal(await a.get("rv-counts").innerText(), "1 / 1 / 0");
  await a.details("rv-retest");
  await a.get("rv-priority").selectOption({ index: 1 });
  await a.get("rv-material").selectOption("table");
  assert.equal(await a.get("rv-pin").isDisabled(), true);
  await a.get("rv-applicable").press("Space");
  await a.enter("rv-pin");
  assert.equal(await a.get("rv-pin").isDisabled(), true);
  await a.enter("use-close");
  await a.get("third-task").selectOption("routine");
  await a.enter("third");
  const check = a.get("ad-checklist");
  const body = await check.innerText();
  assert.match(body, /Table and units/);
  assert.doesNotMatch(
    body,
    /private-version|fixture-setup|21 kg|12 kg|Right first time|Fixed before sending/,
  );
  await check.getByRole("button").press("Enter");
  assert.equal(await check.count(), 0);
  assert.deepEqual(errors, []);
});

test("9.298 · on reopen verify originals again, handle a stale tab and revoke only dependants", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const context = await browser.newContext({
    locale: "en",
    viewport: { width: 384, height: 820 },
    reducedMotion: "reduce",
    serviceWorkers: "block",
  });
  context.setDefaultTimeout(12000);
  const page = await context.newPage();
  const errors = await openSession(page, "en");
  const a = active(page);
  const s = session(page);
  await a.open(true);
  await s.drafts();
  await a.enter("basis-open");
  await a.enter("basis-lock");
  await s.fill("a");
  await s.fill("b");
  await s.space("basis-equal");
  await s.value("basis-review", "answer");
  await a.enter("basis-commit");
  await a.get("basis-note").waitFor();
  assert.equal(await a.get("basis-admitted").innerText(), "1 / 1");
  await a.save();
  const original = await a.journal();
  assert.equal(original.sheets?.[0].basis?.length, 1);
  assert.doesNotMatch(JSON.stringify(original), /LOCAL_ONLY|Qty|2026-01-01|build-a|temp=0/);
  await page.reload({ waitUntil: "networkidle" });
  await a.open();
  await a.recover(table("21"));
  await a.recover(table());
  assert.equal(await a.get("basis-admitted").innerText(), "0 / 1");
  await a.enter('basis-resume="0"');
  await a.enter("basis-lock");
  await a.get("basis-previous").waitFor();
  assert.doesNotMatch(await a.get("basis-inquiry").innerText(), new RegExp(marker));
  await s.fill("a");

  const other = await context.newPage();
  const second = await openSession(other, "en");
  const b = active(other);
  const x = session(other);
  await b.open();
  await b.recover(table("21"));
  await b.recover(table());
  await b.enter('basis-resume="0"');
  await b.enter("basis-lock");
  await x.fill("a", "old", "old");
  await x.fill("b");
  await x.space("basis-equal");
  await x.value("basis-review", "changed");
  await x.space("basis-carry");
  await x.enter("basis-commit");
  await x.get("basis-replace").waitFor();
  assert.ok(await x.get("basis-commit").isDisabled());
  await x.space("basis-replace");
  await x.enter("basis-commit");
  await b.save();
  await a.get("rv-conflict").waitFor();
  assert.match(await a.get("rv-conflict").innerText(), /Effective dates.*Sources.*Attribution/);
  await a.enter("rv-ignore");
  assert.equal(await a.get("bs-output=a").getAttribute("data-state"), "full");
  assert.equal((await a.journal()).sheets?.[0].basis?.[0].finding, "late");

  await b.details("rv-share");
  await b.enter("rv-preview");
  const preview = await b.get("rv-share").locator("pre").innerText();
  const [file] = await Promise.all([other.waitForEvent("download"), b.enter("rv-download")]);
  assert.deepEqual(JSON.parse(await readFile(await file.path(), "utf8")), JSON.parse(preview));
  assert.equal(JSON.parse(preview).materialChecks, "suppressed");
  assert.doesNotMatch(preview, /[0-9a-f]{16}|0012|Qty|LOCAL_ONLY|late|temp=0/);
  await b.enter("use-close");
  await b.get("third-task").selectOption("routine");
  await b.enter("third");
  const handoff = await b.get("ad-checklist").innerText();
  assert.match(handoff, /Table and units/);
  assert.doesNotMatch(handoff, /Qty|LOCAL_ONLY|0012|21 kg|12 kg|temp=0|Different versions/);
  await page.reload({ waitUntil: "networkidle" });
  await a.open();
  await a.recover(table("21"));
  await a.recover(table());
  await a.enter('basis-resume="0"');
  await a.details("basis-withdraw");
  await a.enter('basis-forget="0"');
  await a.get("basis-impact").waitFor();
  await a.enter("basis-purge");
  await a.get("review-open").waitFor();
  const after = await a.journal();
  assert.deepEqual(after.history, original.history);
  assert.deepEqual(after.sheets?.[0].drafts, original.sheets?.[0].drafts);
  assert.equal(after.sheets?.[0].basis, undefined);
  assert.deepEqual([...s.send, ...x.send, ...errors, ...second], []);
});

test("9.308 · 41–45 · restore one group, isolate conflicting rules, share bands and revoke a page", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const context = await browser.newContext({
    locale: "en",
    viewport: { width: 380, height: 840 },
    reducedMotion: "reduce",
    serviceWorkers: "block",
  });
  context.setDefaultTimeout(10000);
  const page = await context.newPage();
  const errors = await openSession(page, "en");
  const a = active(page);
  const w = whole(page);
  const progress = (book: Book) => book.sheets![0].basis![0].batch;
  const sensitive = /甲仓|乙仓|ID,Group|,kg|LOCAL_ONLY|p2r2|"001[2-5]"|build-a|temp=0/;
  async function pause(p: Page) {
    await p.locator("[data-batch-pause]").press("Enter");
    await p.locator('[data-batch-saved="true"]').waitFor();
  }
  async function resume(p: Page, rounding?: string) {
    const r = active(p);
    const x = whole(p);
    await r.open();
    await r.recover(table("21"));
    await r.recover(table());
    await x.enter('batch-open="0"');
    await x.get("batch-progress").waitFor();
    assert.equal(await x.get("batch-result").count(), 0);
    assert.doesNotMatch(await x.get("batch-desk").innerText(), /甲仓|乙仓|ID,Group|LOCAL_ONLY/);
    await x.enter("batch-start");
    assert.equal(await x.get("bscope-text=p1").inputValue(), "");
    await x.get("bscope-text=p1").fill(sourcePages[0]);
    await x.enter("bscope-add");
    await x.get("bscope-text=p2").fill(sourcePages[1]);
    await x.space("bscope-complete");
    await x.space("bscope-consent");
    await x.enter("bscope-apply");
    await x.get("batch-restored").waitFor();
    assert.match(await x.get("batch-restored").innerText(), /乙仓$/);
    if (rounding) await x.value("batch-rounding", rounding);
    await x.enter("batch-freeze");
    assert.equal(await x.get("batch-answer=a").inputValue(), "");
    await x.answers();
    await x.enter("batch-problems");
    assert.equal(await x.get("batch-group").inputValue(), "1");
    await x.enter("batch-return");
  }
  await a.open(true);
  await w.confirmed();
  await w.source();
  await w.answers();
  await w.enter("batch-problems");
  await w.value("batch-group", "1");
  await w.enter("batch-return");
  await pause(page);
  await a.save();
  const original = await a.journal();
  assert.equal(progress(original)?.focus, 1);
  assert.ok(progress(original)?.pending.includes(1));
  assert.doesNotMatch(JSON.stringify(original), sensitive);

  await page.reload({ waitUntil: "networkidle" });
  await resume(page);
  const other = await context.newPage();
  const second = await openSession(other, "en");
  const b = active(other);
  const x = whole(other);
  await resume(other, "line");
  await w.enter("batch-problems");
  await w.value("batch-group", "0");
  await x.space("batch-carry");
  await pause(other);
  await b.save();
  await a.get("rv-conflict").waitFor();
  assert.match(await a.get("rv-conflict").innerText(), /rounding.*subtotals.*references/i);
  await a.enter("rv-ignore");
  assert.equal(await w.get("batch-group").inputValue(), "0");
  const newer = await b.journal();
  assert.equal(progress(newer)?.rounding, "line");
  assert.notEqual(progress(newer)?.rules, progress(original)?.rules);
  assert.doesNotMatch(JSON.stringify(newer), sensitive);

  await b.details("rv-share");
  await b.enter("rv-preview");
  const preview = await b.get("rv-share").locator("pre").innerText();
  const [file] = await Promise.all([other.waitForEvent("download"), b.enter("rv-download")]);
  assert.deepEqual(JSON.parse(await readFile(await file.path(), "utf8")), JSON.parse(preview));
  assert.equal(Object.hasOwn(JSON.parse(preview), "batchReviews"), false);
  assert.doesNotMatch(preview, sensitive);
  assert.doesNotMatch(preview, /[0-9a-f]{16}|rounding|precision|subtotal/);
  await b.enter("use-close");
  await b.get("third-task").selectOption("routine");
  await b.enter("third");
  const carry = await b.get("ad-batch").innerText();
  assert.match(carry, /Details and subtotals.*Round each line/);
  assert.doesNotMatch(carry, sensitive);
  await other.close();

  await page.reload({ waitUntil: "networkidle" });
  await resume(page);
  await w.details("batch-remove");
  await w.value("batch-page-drop", "p2");
  assert.match(await w.get("batch-impact").innerText(), /乙仓/);
  assert.doesNotMatch(await w.get("batch-impact").innerText(), /甲仓/);
  await w.enter("batch-drop");
  await w.get("batch-reselect").waitFor();
  assert.equal(await w.get("batch-result").count(), 0);
  await w.details("batch-source");
  assert.match(await w.get("batch-source").innerText(), /甲仓.*0012/);
  assert.doesNotMatch((await w.get("batch-desk").textContent())!, /乙仓|0014|0015|p2r/);
  await a.save();
  const after = await a.journal();
  assert.equal(progress(after), undefined);
  assert.deepEqual(after.history, original.history);
  assert.deepEqual(after.sheets?.[0].drafts, original.sheets?.[0].drafts);
  assert.doesNotMatch(JSON.stringify(after), sensitive);
  assert.deepEqual([...errors, ...second, ...x.send, ...w.send], []);
});

test("9.318 · restore a notice, reconcile two branches, inspect the cutoff and forget private sources", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const context = await browser.newContext({
    locale: "en",
    viewport: { width: 382, height: 855 },
    serviceWorkers: "block",
    reducedMotion: "reduce",
  });
  context.setDefaultTimeout(19000);
  const page = await context.newPage();
  const errors = await openSession(page, "en");
  const w = whole(page),
    a = active(page);
  const { noticeExample } = await import("@/features/agent/movement-notice");
  const secret = /ID,Source|0016,|甲仓|乙仓|p1r2|2026-01-06|kg,|T5,S|T1,S|LOCAL_ONLY/;
  const saved = (r: Book) => r.sheets![0].basis![0].batch?.movement;
  async function open(tab: Page, first = false, csv = noticeExample) {
    const r = active(tab),
      x = whole(tab);
    await r.open(first);
    if (first) await x.confirmed();
    else {
      await r.recover(table("21"));
      await r.recover(table());
    }
    await x.source();
    if (first) await x.answers();
    await x.enter("mv-open");
    assert.doesNotMatch(await x.get("mv-desk").innerText(), secret);
    assert.equal(await x.get("mv-result").count(), 0);
    if (!first) await x.get("mv-bookmark").waitFor();
    await x.space("mv-authorize");
    await x.enter("mv-begin");
    assert.equal(await x.get("mn-text").inputValue(), "");
    await x.get("mn-start").fill("2026-01-01T00:00Z");
    await x.get("mn-end").fill("2026-01-06T00:00Z");
    await x.get("mn-text").fill(csv);
    await x.space("mn-complete");
    await x.space("mn-consent");
    await x.enter("mn-apply");
    await x.get("mv-result").waitFor();
  }
  await open(page, true);
  await w.enter("mv-step=T3");
  await w.space("mv-verified");
  await w.enter("mv-rollback");
  assert.match(await w.get("mv-preview").innerText(), /20 kg.*8 kg/);
  await w.enter("mv-live");
  assert.equal(await w.get("mv-received").innerText(), "30 kg");
  await w.enter("mv-save");
  await w.get("mv-saved=true").waitFor();
  await a.save();
  const original = await a.journal();
  assert.equal(saved(original)?.focus, 2);
  assert.doesNotMatch(JSON.stringify(original), secret);
  await page.reload({ waitUntil: "networkidle" });
  await open(page);
  await w.get("mv-restored").waitFor();
  await page.locator("[data-mv-step=T3]:focus").waitFor();
  await w.enter("mv-step=T5");
  await w.value("mv-parent", "T2");
  const other = await context.newPage();
  const second = await openSession(other, "en");
  const x = whole(other),
    b = active(other);
  await open(other, false, noticeExample.replace("withdraw,0012,T1,T1,甲仓,,kg", "set,0012,T1,,甲仓,9,kg"));
  await x.get("mv-different").waitFor();
  assert.equal(await x.get("mv-received").innerText(), "27 kg");
  await x.space("mv-carry=withdraw");
  await x.space("mv-carry=crossPeriod");
  await x.enter("mv-save");
  await x.get("mv-saved=true").waitFor();
  await b.save();
  await w.get("mv-conflict").waitFor();
  assert.match(await w.get("mv-conflict").innerText(), /Withdrawal.*Edit.*#5/i);
  await a.enter("rv-ignore");
  assert.equal(await w.get("mv-parent").inputValue(), "T2");
  assert.equal(await w.get("mv-received").innerText(), "30 kg");
  await b.details("rv-share");
  await b.enter("rv-preview");
  const summary = await b.get("rv-share").locator("pre").innerText();
  const [download] = await Promise.all([other.waitForEvent("download"), b.enter("rv-download")]);
  assert.deepEqual(JSON.parse(await readFile(await download.path(), "utf8")), JSON.parse(summary));
  assert.doesNotMatch(summary, secret);
  assert.doesNotMatch(summary, /changeReviews|fingerprint|withdraw|path|[0-9a-f]{16}/);
  await b.enter("use-close");
  await b.get("third-task").selectOption("routine");
  await b.enter("third");
  const carry = await b.get("ad-batch").innerText();
  assert.match(carry, /withdrawals.*cutoffs/i);
  assert.doesNotMatch(carry, secret);
  await other.close();
  await page.reload({ waitUntil: "networkidle" });
  await open(page);
  await w.details("mv-revoke");
  await w.space("mv-erase");
  await w.enter("mv-drop");
  await w.get("mv-cleared").waitFor();
  assert.equal(
    await page.locator("[data-mv-result],[data-mv-undo],[data-mn-text],[data-mv-preview]").count(),
    0,
  );
  await a.save();
  const after = await a.journal();
  assert.equal(saved(after), undefined);
  assert.deepEqual(after.history, original.history);
  assert.deepEqual(after.sheets![0].drafts, original.sheets![0].drafts);
  assert.deepEqual([...w.send, ...x.send, ...errors, ...second], []);
});

test("9.328 · reselect originals, isolate mutually exclusive readings, purge and transfer policy only", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const context = await browser.newContext({
    locale: "en",
    viewport: { width: 390, height: 860 },
    serviceWorkers: "block",
    reducedMotion: "reduce",
  });
  context.setDefaultTimeout(22000);
  const page = await context.newPage(),
    errors = await openSession(page, "en"),
    w = whole(page),
    a = active(page);
  const saved = (r: Book) => r.sheets![0].basis![0].batch?.statement;
  const privateText = /PRIVATE_329|withdraw only this|0012|2026-01-06|甲仓/;
  async function open(tab: Page, first = false) {
    const r = active(tab),
      x = whole(tab);
    await r.open(first);
    if (first) await x.confirmed();
    else {
      await r.recover(table("21"));
      await r.recover(table());
    }
    await x.source();
    if (first) await x.answers();
    await x.enter("mv-open");
    assert.ok(await x.get("st-open").isDisabled());
    await x.space("mv-authorize");
    await x.enter("st-open");
    assert.equal(await tab.locator("[data-st-demo]").count(), 0);
    assert.equal(await x.get("se-text").inputValue(), "");
    assert.doesNotMatch(await x.get("st-desk").innerText(), /PRIVATE_329/);
    await x.get("st-start").fill("2026-01-01T00:00Z");
    await x.get("st-end").fill("2026-01-06T00:00Z");
    const ids: string[] = [];
    for (const [i, intent] of ["proposal", "example", "withdraw"].entries()) {
      const f = "M" + (i + 1);
      await x.get("se-text").fill("PRIVATE_329 " + intent + " 0012");
      await x.space("se-consent");
      await x.enter("se-add");
      await x.space("se-early=" + f);
      await x.space("se-missing=" + f);
      await x.value("se-scope=" + f, "current");
      await x.value("se-period=" + f, "current");
      await x.value("se-role=" + f, "sender");
      await x.enter("se-mark=" + f);
      const el = tab.locator("[data-se-layer]:focus");
      await el.waitFor();
      const id = (await el.getAttribute("data-se-layer"))!;
      ids.push(id);
      const part = x.get("se-fragment=" + f);
      await part.locator("[data-se-layer]").selectOption(intent === "example" ? "example" : "body");
      await part.locator("[data-se-intent]").selectOption(intent);
      if (intent === "withdraw") await part.locator("[data-se-kind]").selectOption("withdraw");
      await part.locator("[data-se-key]").fill("0012");
    }
    assert.equal(await x.get("st-pending").innerText(), "1");
    return ids;
  }
  async function respond(tab: Page, target: string) {
    const x = whole(tab);
    await x.details("st-reply");
    await x.value("st-effect", "message");
    await x.value("st-target", target);
    await x.get("st-answer").fill("withdraw only this");
    await x.space("st-verify");
    await x.enter("st-confirm");
    assert.equal(await x.get("st-pending").innerText(), "0");
    await x.space("st-carry");
    await x.enter("st-save");
    await x.get("st-saved").waitFor();
    await active(tab).save();
  }
  const first = await open(page, true);
  await respond(page, first[0]);
  const before = await a.journal();
  assert.equal(saved(before)?.links[0].to, 0);
  assert.doesNotMatch(JSON.stringify(saved(before)), privateText);
  await page.reload({ waitUntil: "networkidle" });
  await open(page);
  await w.enter("st-resume");
  await page.locator("[data-se-fragment=M1] [data-se-layer]:focus").waitFor();
  assert.equal(await w.get("st-pending").innerText(), "1");
  await w.details("st-reply");
  await w.value("st-effect", "message");
  await w.get("st-answer").fill("private local draft");
  const other = await context.newPage(),
    second = await openSession(other, "en"),
    b = active(other),
    x = whole(other);
  const alt = await open(other);
  await respond(other, alt[1]);
  await w.get("st-conflict").waitFor();
  assert.match(await w.get("st-conflict").innerText(), /#3.*#1.*#2/);
  await a.enter("rv-ignore");
  assert.equal(await w.get("st-answer").inputValue(), "private local draft");
  await b.details("rv-share");
  await b.enter("rv-preview");
  const preview = await b.get("rv-share").locator("pre").innerText();
  const [file] = await Promise.all([other.waitForEvent("download"), b.enter("rv-download")]);
  assert.deepEqual(JSON.parse(await readFile(await file.path(), "utf8")), JSON.parse(preview));
  assert.doesNotMatch(preview, privateText);
  assert.doesNotMatch(preview, /clarificationChecks|unsafeAdoptions|[a-f0-9]{64}/);
  await b.enter("use-close");
  await b.get("third-task").selectOption("routine");
  await b.enter("third");
  assert.match(await b.get("ad-batch").innerText(), /Clarify the withdrawal target.*Require a receipt/i);
  assert.doesNotMatch(await b.get("ad-batch").innerText(), privateText);
  await other.close();
  await page.reload({ waitUntil: "networkidle" });
  await open(page);
  await w.enter("se-drop=M1");
  assert.doesNotMatch((await w.get("st-desk").textContent())!, /PRIVATE_329 proposal/);
  await a.save();
  const after = await a.journal();
  assert.equal(saved(after), undefined);
  assert.deepEqual(after.history, before.history);
  assert.deepEqual([...w.send, ...x.send, ...errors, ...second], []);
});

test("9.338 · resume only after reselection, isolate two readings and carry only the check", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const context = await browser.newContext({
    viewport: { width: 390, height: 900 },
    locale: "en",
    serviceWorkers: "block",
    reducedMotion: "reduce",
  });
  context.setDefaultTimeout(35000);
  const page = await context.newPage(),
    errors = await openSession(page, "en"),
    w = whole(page),
    a = active(page);
  const saved = (r: Book) => r.sheets![0].basis![0].batch?.statement?.finding;
  const privateTokens = /EXCERPT_339|PRIVATE_REVIEW_339|secret-unit-id|independent-339/;
  async function open(tab: Page, initial = false, claim = false, shifted = false) {
    const x = whole(tab),
      r = active(tab);
    await r.open(initial);
    if (initial) await x.confirmed();
    else {
      await r.recover(table("21"));
      await r.recover(table());
    }
    await x.source();
    if (initial) await x.answers();
    await x.enter("mv-open");
    await x.space("mv-authorize");
    await x.enter("st-open");
    await x.get("st-start").fill(shifted ? "2026-01-02T00:00Z" : "2026-01-01T00:00Z");
    await x.get("st-end").fill("2026-01-06T00:00Z");
    await x.get("se-text").fill("EXCERPT_339 quote only");
    await x.space("se-consent");
    await x.enter("se-add");
    await x.space("se-early=M1");
    await x.space("se-missing=M1");
    await x.value("se-scope=M1", "current");
    await x.value("se-period=M1", "current");
    await x.value("se-role=M1", "sender");
    await x.enter("se-mark=M1");
    await tab.locator("[data-se-layer]:focus").waitFor();
    await x.value("se-layer", "body");
    await x.value("se-intent", "proposal");
    await x.get("se-key").fill("secret-unit-id");
    await x.details("sj-open");
    await x.enter("sj-freeze");
    await x.get("sj-open").locator("h4:focus").waitFor();
    assert.equal(await x.get("sj-answer=a").inputValue(), "");
    await x.get("sj-answer=a").fill("PRIVATE_REVIEW_339 12 kg");
    await x.enter("fd-open=a");
    await tab.locator("[data-fd-heading]:focus").waitFor();
    assert.doesNotMatch(await x.get("fd-desk").innerText(), /EXCERPT_339|PRIVATE_REVIEW_339|independent-339/);
    if (!initial) await x.get("fd-old").waitFor();
    await x.get("fd-model").fill("independent-339");
    await x.space("fd-consent");
    await x.enter("fd-use");
    await x.value("fe-ending", "complete");
    await x.get("fe-raw").press("ControlOrMeta+a");
    await x.enter("fe-add");
    await x.get("fe-area").press("ControlOrMeta+a");
    await x.enter("fe-mark");
    await tab.locator("[data-fe-layer]:focus").waitFor();
    await x.value("fe-layer", "model");
    await x.value("fe-use", claim ? "delivery" : "quote");
    await x.value("fe-polarity", "affirm");
    return x;
  }
  async function remember(tab: Page) {
    const x = whole(tab);
    await x.space("fd-carry");
    await x.enter("fd-save");
    await x
      .get("fd-message")
      .filter({ hasText: /Bookmark/ })
      .waitFor();
    await active(tab).save();
  }
  await open(page, true);
  await remember(page);
  const before = await a.journal();
  assert.equal(saved(before)?.kind, "quote");
  assert.doesNotMatch(JSON.stringify(before), privateTokens);
  // The same answer and excerpt under a different reporting period must not restore.
  await page.reload({ waitUntil: "networkidle" });
  await open(page, false, false, true);
  await w.enter("fd-return");
  await w.get("fd-message").filter({ hasText: /Recheck/ }).waitFor();
  assert.deepEqual(saved(await a.journal()), saved(before));
  await page.reload({ waitUntil: "networkidle" });
  await open(page);
  await w.enter("fd-return");
  await page.locator("[data-fe-area]:focus").waitFor();
  await w.enter("fe-back");
  await w.value("fe-layer", "nested");
  await w.enter("fd-return");
  await w
    .get("fd-message")
    .filter({ hasText: /Recheck/ })
    .waitFor();
  await w.value("fe-layer", "model");
  await w.value("fe-use", "quote");
  await w.value("fe-polarity", "affirm");
  const second = await context.newPage(),
    errors2 = await openSession(second, "en"),
    b = active(second);
  const x = await open(second, false, true);
  await remember(second);
  assert.equal(saved(await b.journal())?.kind, "claim");
  await w.get("fd-conflict").waitFor();
  assert.match(await w.get("fd-conflict").innerText(), /Quote.*Adopted/);
  await a.enter("rv-ignore");
  assert.equal(await w.get("fe-use").inputValue(), "quote");
  await b.details("rv-share");
  await b.enter("rv-preview");
  const preview = await b.get("rv-share").locator("pre").innerText();
  const [file] = await Promise.all([second.waitForEvent("download"), b.enter("rv-download")]);
  assert.deepEqual(JSON.parse(await readFile(await file.path(), "utf8")), JSON.parse(preview));
  assert.doesNotMatch(preview, privateTokens);
  assert.doesNotMatch(preview, /deliveryReviews|deliveryRisks|[a-f0-9]{64}/);
  await b.enter("use-close");
  await b.get("third-task").selectOption("routine");
  await b.enter("third");
  assert.match(await b.get("ad-batch").innerText(), /Distinguish quotes from delivery/);
  assert.doesNotMatch(await b.get("ad-batch").innerText(), privateTokens);
  await second.close();
  await page.reload({ waitUntil: "networkidle" });
  await open(page, false, true);
  await w.enter("fd-purge");
  await page.locator("[data-fd-heading]:focus").waitFor();
  await w.get("fd-old").waitFor({ state: "hidden" });
  await a.save();
  const after = await a.journal();
  assert.equal(saved(after), undefined);
  assert.deepEqual(after.history, before.history);
  assert.deepEqual([...w.send, ...x.send, ...errors, ...errors2], []);
});
