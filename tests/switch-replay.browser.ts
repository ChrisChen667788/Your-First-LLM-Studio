import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { chromium, webkit, type Locator } from "playwright";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

const base = process.env.BENCHMARK_BROWSER_BASE_URL ?? "http://127.0.0.1:3011";
const file = (data: string | Buffer, name = "session-private.jsonl") => ({
  name,
  mimeType: "application/x-ndjson",
  buffer: typeof data === "string" ? Buffer.from(data) : data,
});
const ids = ["private-33", "private-20", "private-16"];
const ref = ids.map((custom_id) => JSON.stringify({ custom_id, expected: { quantity: 1 } }));
const sheet = (v: number[], reverse = false) =>
  v
    .map((n, i) =>
      JSON.stringify({
        custom_id: ids[i],
        status: "complete",
        output: n < 0 ? "```json\n{}\n```" : { quantity: n },
      }),
    )
    .map((line, i, all) => (reverse ? all[all.length - 1 - i] : line))
    .join("\n");
const focused = (el: Locator) => el.evaluate((node) => node === document.activeElement);

test("repeat a four-sheet review, isolate missing grades and export only selected references", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const names = new Set<string>();
  for (const locale of ["zh-CN", "en", "zh-TW", "ja", "ko"]) {
    const page = await browser.newPage({
      locale,
      viewport: { width: 320, height: 900 },
      serviceWorkers: "block",
      reducedMotion: "reduce",
      colorScheme: ["ja", "en"].includes(locale) ? "dark" : "light",
    });
    const requests: string[] = [];
    let local = false;
    page.setDefaultTimeout(12000);
    page.on("pageerror", (e) => requests.push(e.message));
    page.on("websocket", () => requests.push("socket"));
    await page.route("**/*", (route) => {
      const req = route.request(),
        url = new URL(req.url());
      if (url.origin === new URL(base).origin) {
        if (req.method() === "GET" && url.pathname.startsWith("/_next/static/")) return route.continue();
        if (req.headers()["x-device-action"] === "available" && !req.postDataBuffer())
          return route.fulfill({ status: 403, json: { enabled: false } });
        if (!local && req.method() === "GET") return route.continue();
      }
      requests.push(req.method() + " " + url.pathname);
      return route.abort();
    });
    await page.goto(base + "/benchmarks/device-check");
    await page.waitForFunction((l) => document.documentElement.lang === l, locale);
    await page.waitForLoadState("networkidle");
    const panel = page.locator('[data-load="local-capacity"]');
    const single = panel.locator("[data-personal-json-check]");
    const batch = single.locator("[data-personal-json-batch]");
    for (const p of [panel, single, batch]) await p.locator(":scope > summary").press("Enter");
    await batch.locator("[data-dual-toggle]").press("Space");
    local = true;
    const refBox = batch.locator('[data-jsonl-side="expected"]');
    await refBox.fill(ref.join("\n"));
    await batch.locator('[data-jsonl-side="observed"]').fill(sheet([1, 2, 2]));
    await batch.locator('[data-jsonl-side="candidate"]').fill(sheet([-1, 2, 1]));
    await batch.locator("[data-jsonl-inspect]").press("Enter");
    const review = batch.locator("[data-switch-replay]"),
      entry = review.locator(":scope > summary");
    names.add(await entry.innerText());
    await entry.press("Enter");
    const repeat = review.locator("[data-replay-input=repeat]"),
      candidate = review.locator("[data-replay-input=C]");
    const run = review.locator("[data-replay-compare]"),
      result = review.locator("[data-replay-output]");
    await run.press("Enter");
    await review.locator("[data-replay-error=empty]").waitFor();
    assert.ok(await focused(repeat));
    const pick = review.locator("[data-replay-file=repeat]");
    if (locale === "en") {
      await pick.setInputFiles(file(Buffer.from([0xff])));
      await review.locator("[data-replay-error=encoding]").waitFor();
      await page.evaluate(() => {
        const read = File.prototype.arrayBuffer;
        File.prototype.arrayBuffer = function () {
          return this.name !== "slow.jsonl"
            ? read.call(this)
            : new Promise<ArrayBuffer>((resolve) => {
                document.addEventListener("resume-read", () => resolve(new TextEncoder().encode("stale").buffer), {
                  once: true,
                });
              });
        };
      });
      await pick.setInputFiles(file("stale", "slow.jsonl"));
      await repeat.fill("mine");
      await page.evaluate(() => document.dispatchEvent(new Event("resume-read")));
      assert.equal(await repeat.inputValue(), "mine");
    }
    await pick.setInputFiles(file(sheet([-1, 2, 1], true)));
    await candidate.fill(sheet([1, 1, 2], true));
    await run.press("Enter");
    await result.waitFor();
    assert.ok(await focused(result));
    for (const key of ["recovery", "relapse", "gap"])
      assert.equal(await result.locator("[data-replay-group=" + key + "]").innerText(), "1");
    assert.equal(await result.locator("[data-replay-row]").getAttribute("data-replay-row"), "1");
    await batch.locator("[data-jsonl-inspect]").press("Enter");
    assert.equal(await repeat.inputValue(), sheet([-1, 2, 1], true));
    await result.locator("[data-replay-source=repeat]").press("Enter");
    assert.ok(await focused(repeat));
    assert.equal(
      await repeat.evaluate((el: HTMLTextAreaElement) => el.value.slice(el.selectionStart, el.selectionEnd)),
      sheet([-1, 2, 1]).split("\n")[0],
    );
    await result.locator("[data-replay-risk]").press("Enter");
    const budget = result.locator("[data-replay-budget]");
    assert.match(await budget.innerText(), /= 4/);
    const filter = result.locator("[data-replay-filter]");
    await filter.selectOption("unstable");
    assert.equal(await result.locator("[data-replay-row]").count(), 0);
    await filter.selectOption("recovery");
    assert.equal(await result.locator("[data-replay-row]").getAttribute("data-replay-row"), "2");
    const allow = result.locator("[data-replay-consent]"),
      subset = result.locator("[data-replay-subset]");
    await allow.press("Space");
    await result.locator("[data-replay-pick]").press("Space");
    assert.ok(await subset.isDisabled());
    assert.match(await budget.innerText(), /= 6/);
    await result.locator("[data-replay-undo]").press("Enter");
    assert.ok(await subset.isDisabled());
    assert.match(await budget.innerText(), /= 4/);
    await checkAnalysisPanel(review, "second-model-" + locale);
    if (locale === "zh-CN") {
      await allow.press("Space");
      const [data] = await Promise.all([page.waitForEvent("download"), subset.press("Enter")]);
      assert.equal(await readFile(await data.path(), "utf8"), ref[0] + "\n" + ref[2]);
      const [summary] = await Promise.all([
        page.waitForEvent("download"),
        result.locator("[data-replay-counts]").press("Enter"),
      ]);
      const counts = await readFile(await summary.path(), "utf8");
      assert.doesNotMatch(counts, /private|quantity|output/);
      assert.equal(JSON.parse(counts).expected, 3);
      assert.equal(JSON.parse(counts).groups.relapse, 1);
    }
    await review.locator("[data-replay-clear]").press("Enter");
    assert.ok(await focused(repeat));
    assert.equal(await result.count(), 0);
    assert.equal(await refBox.inputValue(), ref.join("\n"));
    await refBox.fill(ref[0]);
    assert.equal(await review.count(), 0);
    assert.deepEqual(requests, []);
    await page.close();
  }
  assert.equal(names.size, 5);
});
