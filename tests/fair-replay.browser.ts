import assert from "node:assert/strict";
import test from "node:test";
import { chromium, webkit } from "playwright";
import { openSession } from "./fixtures/triage-session";
import { session } from "./fixtures/basis-session";
import { A1, B1, B2, B3, chat } from "./fixtures/fair-case";

test("9.389 · 42–44,48 · manual / suggested / suggested / manual on the same saved material", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const ctx = await browser.newContext({ locale: "zh-CN", reducedMotion: "reduce", serviceWorkers: "block" });
  t.after(() => ctx.close());
  const all: string[] = [];
  async function open() {
    const page = await ctx.newPage();
    page.setDefaultTimeout(11000);
    const w = session(page),
      errors = await openSession(page, "zh-CN");
    page.on("request", (r) => {
      if (
        r.method() !== "GET" &&
        !(r.method() === "PUT" && new URL(r.url()).pathname === "/api/agent/sessions")
      )
        all.push(r.method());
    });
    await w.enter("lc-launch");
    await w.enter("ex-open");
    return { page, w, errors };
  }
  async function run(kind: "manual" | "suggested") {
    const { page, w, errors } = await open();
    const start = performance.now();
    let inspected = 0;
    const manual = kind === "manual";
    for (const side of ["a", "b"]) {
      await w.enter("ex-add=" + side);
      await w
        .get("ex-file")
        .setInputFiles({
          name: "same.json",
          mimeType: "application/json",
          buffer: Buffer.from(side === "a" ? chat(A1) : chat(B1, B2, B3)),
        });
      if (side === "b") {
        await w.value("ex-attempt", "2");
        assert.equal(await w.get("ex-text").inputValue(), B3.content);
        if (manual) {
          await w.value("ex-attempt", "1");
          await w.get("ex-empty").waitFor();
          inspected++;
          await w.value("ex-attempt", "0");
          assert.equal(await w.get("ex-text").inputValue(), B1.content);
          inspected++;
        }
      }
      inspected++;
      await w.value("ex-phase", side === "a" || manual ? "first" : "later");
      await w.enter("ex-quick");
    }
    await w.value("ex-relation", "distinct");
    await w.space("ex-verify");
    await w.enter("fi-open");
    for (const side of ["a", "b"]) {
      await w.enter("fi-bind=" + side);
      await w.enter("fi-own");
      await w.space("fi-complete");
      await w.space("fi-confirm");
      await w.enter("fi-link");
    }
    if (!manual) {
      assert.equal(await w.get("fi-need=limited").count(), 1);
      await w.value("fi-suggest", "0");
      assert.ok((await w.get("fi-preview").innerText()).includes(B1.content));
      await w.enter("fi-use");
    }
    await w.get("fi-verdict=same").waitFor();
    await w.enter("fi-share");
    const receipt = JSON.parse((await w.get("fi-json").textContent())!);
    assert.equal(receipt.counts[1].failed, 1);
    assert.equal(receipt.counts[1].requests, 3);
    assert.deepEqual([...w.send, ...errors, ...all], []);
    t.diagnostic(
      JSON.stringify({
        kind,
        scriptElapsedMs: Math.round(performance.now() - start),
        inspected,
        wrongPair: 0,
        missedFailure: 0,
        modelRequests: all.length,
      }),
    );
    return { page, w, errors, receipt };
  }
  const one = await run("manual");
  const two = await run("suggested");
  assert.deepEqual(one.receipt, two.receipt);
  await one.w.enter("fi-drop=b");
  await two.w.get("fi-need=input").waitFor();
  assert.equal(await two.w.get("fi-download").count(), 0);
  assert.equal(await two.w.get("fi-bind=a").count(), 1);
  assert.equal(await two.w.get("ex-card").count(), 2);
  await two.page.close();
  await one.page.close();
  const three = await run("suggested");
  assert.deepEqual(three.receipt, one.receipt);
  const side = three.w.get("fi-side=a");
  await side.locator("[data-fi-input]>summary").press("Enter");
  const block = side.locator("[data-fi-block]").first();
  await block.evaluate((el: HTMLTextAreaElement) => {
    el.focus();
    el.setSelectionRange(2, 4);
  });
  await side.locator("[data-fi-mask]").first().press("Enter");
  assert.equal(await block.inputValue(), "核对██ 0012");
  await three.w.get("fi-need=coverage").waitFor();
  assert.equal(await three.w.get("fi-download").count(), 0);
  await three.page.close();
  const four = await run("manual");
  assert.deepEqual(four.receipt, one.receipt);
  assert.deepEqual([one, two, three, four].flatMap((v) => [...v.w.send, ...v.errors]).concat(all), []);
});
