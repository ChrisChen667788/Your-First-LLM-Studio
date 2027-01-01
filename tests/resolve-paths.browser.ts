import assert from "node:assert/strict";
import test from "node:test";
import { chromium, webkit } from "playwright";
import { openSession } from "./fixtures/triage-session";
import { session } from "./fixtures/basis-session";
import { A1, B1, B2, B3, chat } from "./fixtures/fair-case";

test("9.429 · ABBA · rebind or correct the same missing attestation in place", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ serviceWorkers: "block", reducedMotion: "reduce" });
  page.setDefaultTimeout(8000);
  const errors = await openSession(page, "en"),
    w = session(page);
  const posts: string[] = [];
  page.on("request", (r) => {
    if (
      r.method() !== "GET" &&
      !(r.method() === "PUT" && new URL(r.url()).pathname === "/api/agent/sessions")
    )
      posts.push(r.method());
  });
  await w.enter("lc-launch");
  await w.enter("ex-open");
  for (const side of ["a", "b"]) {
    await w.enter("ex-add=" + side);
    await w.get("ex-file").setInputFiles({
      name: side + ".json",
      mimeType: "application/json",
      buffer: Buffer.from(chat(side === "a" ? A1 : B1)),
    });
    await w.value("ex-phase", "first");
    await w.enter("ex-quick");
  }
  await w.value("ex-relation", "distinct");
  await w.space("ex-verify");
  await page.evaluate(() => {
    document.addEventListener("click", (e) => {
      if (!(e.target instanceof Element)) return;
      for (const attr of ["fi-own", "fi-confirm"])
        if (e.target.hasAttribute("data-" + attr))
          document.body.setAttribute(
            "data-count-" + attr,
            String(Number(document.body.getAttribute("data-count-" + attr) ?? 0) + 1),
          );
    });
  });
  let reference: unknown;
  for (const kind of ["manual", "guided", "guided", "manual"]) {
    const bind = async (side: string, done: boolean) => {
      await w.enter("fi-bind=" + side);
      await w.enter("fi-own");
      if (done) await w.space("fi-complete");
      await w.space("fi-confirm");
      await w.enter("fi-link");
    };
    await w.enter("fi-open");
    await bind("a", true);
    await bind("b", false);
    await w.get("fi-check=b").waitFor();
    assert.equal(await w.get("fi-verdict=same").count(), 0);
    await page.evaluate(() => {
      document.body.dataset["countFiOwn"] = "0";
      document.body.dataset["countFiConfirm"] = "0";
    });
    const start = performance.now();
    if (kind === "manual") await bind("b", true);
    else {
      await w.enter("rs-open");
      await w.enter('rs-preview="0"');
      await w.enter("rs-go");
      await page.locator("[data-fi-check=b] summary:focus").waitFor();
      if (!(await w.get("fi-account=b").count())) await page.keyboard.press("Enter");
      await w.space("fi-account=b");
    }
    await w.get("fi-verdict=same").waitFor();
    const scriptElapsedMs = Math.round(performance.now() - start);
    const [reads, confirms] = await page.evaluate(() => [
      Number(document.body.dataset.countFiOwn),
      Number(document.body.dataset.countFiConfirm),
    ]);
    assert.deepEqual([reads, confirms], kind === "manual" ? [1, 1] : [0, 0]);
    assert.equal(await w.get("fi-drop").count(), 2);
    await w.enter("fi-share");
    const receipt = JSON.parse((await w.get("fi-json").textContent())!);
    assert.deepEqual(
      receipt.counts.map((v: { requests: number }) => v.requests),
      [1, 1],
    );
    if (!reference) reference = receipt;
    assert.deepEqual(receipt, reference);
    if (kind === "guided") {
      await w.enter("fi-undo");
      assert.equal(await w.get("fi-verdict=same").count(), 0);
      assert.equal(await w.get("fi-drop").count(), 2);
    }
    await w.enter("fi-close");
    assert.deepEqual([...w.send, ...posts, ...errors], []);
    t.diagnostic(
      JSON.stringify({
        kind,
        scriptElapsedMs,
        reads,
        confirms,
        modelRequests: posts.length,
        disclosed: w.send.length,
      }),
    );
  }
  // B3 was checked against the requirement. The fairer B1 cannot inherit that judgement.
  await w.enter("ex-clear");
  for (const side of ["a", "b"]) {
    await w.enter("ex-add=" + side);
    await w.get("ex-file").setInputFiles({
      name: side + ".json",
      mimeType: "application/json",
      buffer: Buffer.from(side === "a" ? chat(A1) : chat(B1, B2, B3)),
    });
    if (side === "b") await w.value("ex-attempt", "2");
    await w.value("ex-phase", side === "a" ? "first" : "later");
    await w.enter("ex-quick");
  }
  await w.value("ex-relation", "distinct");
  await w.space("ex-verify");
  await w.enter("pt-open=fact");
  await w.get("fp-value").fill("0012");
  await w.enter("fp-add");
  await w.enter("fp-mark=a-pass");
  await w.enter("fp-mark=b-pass");
  await w.enter("fp-close");
  await w.enter("fi-open");
  for (const side of ["a", "b"]) {
    await w.enter("fi-bind=" + side);
    await w.enter("fi-own");
    await w.space("fi-complete");
    await w.space("fi-confirm");
    await w.enter("fi-link");
  }
  await w.value("fi-suggest", "0");
  await w.enter("fi-use");
  await w.get("fi-scope").waitFor();
  await w.enter("rs-open");
  await w.enter('rs-preview="0"');
  await w.enter("rs-go");
  await page.locator("[data-fi-restore]:focus").waitFor();
  await page.keyboard.press("Enter");
  await w.get("fi-scope").waitFor({ state: "hidden" });
  assert.deepEqual([...w.send, ...posts, ...errors], []);
});
