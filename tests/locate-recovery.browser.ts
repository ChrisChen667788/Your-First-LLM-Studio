import assert from "node:assert/strict";
import test from "node:test";
import { chromium, webkit, type Page } from "playwright";
import { recordsKey, revokeKey } from "@/features/agent/locate-memory";
import { marker, session } from "./fixtures/basis-session";
import { openSession } from "./fixtures/triage-session";

const passage = (side: "a" | "b") => "SKU0012 now 15 kg in " + marker + "-" + side;
const accepted = (page: Page) => page.locator('[data-lc-count="accepted"]');

async function work(page: Page) {
  page.setDefaultTimeout(25000);
  const errors = await openSession(page, "en");
  const w = session(page);
  async function start() {
    await w.enter("lc-launch");
    await w.get("lc-alias").fill(marker + "-job");
    await w.get("lc-key").fill("SKU0012");
    await w.get("lc-old").fill(marker + " SKU0012 originally stated 12 kg");
    assert.ok(await w.get("lc-personal").isDisabled());
    await w.space("lc-permit");
    await w.enter("lc-personal");
    await w.get("lc-confirm").waitFor();
    assert.equal(await page.locator("[data-lc-review],[data-lc-memory],[data-lc-text]").count(), 0);
    await w.space("lc-confirm");
  }
  async function add(side: "a" | "b", role = "final", text = passage(side)) {
    await w.value("lc-side", side);
    await w.value("lc-role", role);
    await w.get("lc-text").fill(text);
    assert.ok(await w.get("lc-add").isDisabled());
    await w.space("lc-consent");
    await w.enter("lc-add");
    await w.get('lc-item="0"').filter({ hasText: text }).waitFor();
    await w.details("lc-memory");
    await page.locator("[data-lc-save]:enabled").waitFor();
  }
  async function save() {
    await w.enter('lc-accept="0"');
    await w.enter("lc-save");
    await w
      .get("lc-notice")
      .filter({ hasText: /^Saved$/ })
      .waitFor();
    await w.get("lc-restore").waitFor();
  }
  await start();
  return { ...w, errors, start, add, save };
}

test(
  "9.348 · personal retest in two tabs keeps authorized sides distinct, including unsaved work",
  { timeout: 150000 },
  async (t) => {
    const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
    t.after(() => browser.close());
    const context = await browser.newContext({
      locale: "en",
      reducedMotion: "reduce",
      serviceWorkers: "block",
      viewport: { width: 1440, height: 970 },
    });
    const p = await context.newPage(),
      q = await context.newPage();
    const left = await work(p),
      right = await work(q);
    async function scopes() {
      const raw = await p.evaluate(
        ([book, pulse]) => ({ book: localStorage.getItem(book), pulse: localStorage.getItem(pulse) }),
        [recordsKey, revokeKey],
      );
      assert.equal(raw.pulse, null);
      assert.ok(!raw.book?.includes(marker) && !raw.book?.includes("SKU0012"));
      return Object.keys(JSON.parse(raw.book ?? "{}"))
        .map((key) => key.slice(-2))
        .sort();
    }
    await left.add("b");
    await right.add("b", "example");
    await right.enter('lc-skip="0"');
    await left.save();
    await right.get("lc-conflict").waitFor();
    await right.enter("lc-dismiss");
    assert.equal(await right.get("lc-count=skipped").innerText(), "1");
    await right.enter("lc-save");
    await right.get("lc-conflict").waitFor();
    assert.equal(await right.get("lc-count=skipped").innerText(), "1");
    assert.deepEqual(await scopes(), [":b"]);

    await left.add("a");
    await left.save();
    assert.deepEqual(await scopes(), [":a", ":b"]);
    await left.value("lc-side", "b");
    await left.enter("lc-revoke");
    await q.locator("[data-lc-review]").waitFor({ state: "detached" });
    assert.equal(await right.get("lc-text").inputValue(), "");
    assert.deepEqual(await scopes(), [":a"]);

    // A second revocation must still reach the other tab without a saved B bookmark.
    await left.add("b");
    await right.add("b");
    await right.enter('lc-accept="0"');
    await left.enter("lc-revoke");
    await q.locator("[data-lc-review]").waitFor({ state: "detached" });
    await left.value("lc-side", "a");
    assert.equal(await accepted(p).innerText(), "1");

    // Restart with identical work alias, then authorize different material before the original.
    await right.enter("lc-exit");
    await q.locator("[data-lc-dialog][open]").waitFor({ state: "detached" });
    await right.start();
    await right.add("a", "final", passage("a") + " changed");
    await right.enter("lc-restore");
    await right
      .get("lc-notice")
      .filter({ hasText: /materials changed/i })
      .waitFor();
    assert.equal(await accepted(q).innerText(), "0");
    await right.enter("lc-exit");
    await q.locator("[data-lc-dialog][open]").waitFor({ state: "detached" });
    await right.start();
    await right.add("a");
    assert.equal(await accepted(q).innerText(), "0");
    await right.enter("lc-restore");
    await accepted(q).filter({ hasText: /^1$/ }).waitFor();
    await right.enter("lc-revoke");
    await p.locator("[data-lc-review]").waitFor({ state: "detached" });
    assert.deepEqual(await scopes(), []);
    assert.deepEqual([...left.errors, ...left.send, ...right.errors, ...right.send], []);
  },
);
