import assert from "node:assert/strict";
import test from "node:test";
import { chromium, webkit } from "playwright";
import { marker, session } from "./fixtures/basis-session";
import { openSession } from "./fixtures/triage-session";
import { slotKey } from "@/features/agent/excerpt-book";
import { localKey } from "@/features/agent/return-check-ledger";

test("9.370–9.378 · 02–05,10,29,41,45 · practice isolation, single-sided grants and a withdrawn column", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const page = await browser.newPage({
    locale: "en",
    serviceWorkers: "block",
    reducedMotion: "reduce",
    viewport: { width: 320, height: 880 },
  });
  page.setDefaultTimeout(18000);
  const errors = await openSession(page, "en"),
    w = session(page);
  const body = "ID,Group,Status\n0012," + marker + ",pending";
  async function choose() {
    await w.enter("ex-add=a");
    await w
      .get("ex-file")
      .setInputFiles({
        name: "sample.json",
        mimeType: "application/json",
        buffer: Buffer.from(
          JSON.stringify({ messages: [{ role: "assistant", model: "fixture", content: body }] }),
        ),
      });
    await w.value("ex-phase", "first");
    await w.enter("ex-quick");
    await w.get("ex-card=a").waitFor();
  }
  await w.enter("lc-launch");
  await w.enter("lc-practice");
  await w.space("lc-confirm");
  await w.enter("lc-demo");
  await w.get("lc-item").first().waitFor();
  await w.enter("ex-open");
  await w.space("ex-pair");
  await choose();
  assert.equal(await w.get("ex-clue=key").inputValue(), "");
  assert.equal(await w.get("ex-book").count(), 0);
  assert.equal(await w.get("ex-add=b").count(), 0);
  assert.equal(await w.get("ex-need=missingB").count(), 0);
  await w.enter("ex-close");
  await page.locator("[data-lc-title]:focus").waitFor();
  await w.enter("lc-close");
  await w.enter("ex-open");
  await w.get("ex-add=b").waitFor();
  assert.equal(await w.get("ex-card").count(), 0);
  assert.ok(!(await w.get("ex-desk").innerText()).includes(marker));
  await w.space("ex-pair");
  await choose();
  await w.get("ex-book").waitFor();
  await w.get("ex-clue=key").fill("0012");
  await w.details("lc-mapping");
  await w.enter("lc-map");
  await w.enter('lc-accept="0"');
  await w.value('ex-mark="0"', "wrong");
  await w.enter('lc-unmap="1"');
  assert.ok(!(await w.get("ex-delivery=a").innerText()).includes(marker));
  assert.ok((await w.get("ex-delivery=a").innerText()).includes("0012"));
  assert.equal(await w.get("ex-mark").count(), 0);
  await w.enter("ex-edit=a");
  assert.ok(!(await w.get("ex-text").inputValue()).includes(marker));
  await w.enter("ex-cancel");
  await w.enter("ex-clear");
  await w.enter("ex-close");
  await page.locator("[data-ex-open]:focus").waitFor();
  assert.deepEqual(
    await page.evaluate((keys) => keys.map((k) => localStorage.getItem(k)), [slotKey, localKey]),
    [null, null],
  );
  assert.deepEqual([...w.send, ...errors], []);
});
