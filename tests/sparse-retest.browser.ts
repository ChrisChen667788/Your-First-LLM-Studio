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

test("retest selected questions only, track changed fields, preserve original answers and isolate stale input", async (t) => {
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

    await entry.press("Enter");
    const repeat = review.locator("[data-replay-input=repeat]"),
      candidate = review.locator("[data-replay-input=C]");
    const run = review.locator("[data-replay-compare]"),
      result = review.locator("[data-replay-output]");
    await repeat.fill(sheet([-1, 2, 1], true));
    await candidate.fill(sheet([1, 1, 2], true));
    await run.press("Enter");
    await result.waitFor();
    const start = result.locator("[data-retest-start]"),
      pick = result.locator("[data-replay-pick]");
    assert.equal(await start.count(), 0);
    await result.locator("[data-replay-risk]").press("Enter");
    names.add(await start.innerText());
    await start.press("Enter");
    const scope = result.locator("[data-sparse-retest]");
    const baseline = scope.locator("[data-retest-input=baseline]"),
      other = scope.locator("[data-retest-input=candidate]");
    const inspect = scope.locator("[data-retest-inspect]"),
      check = scope.locator("[data-retest-preview]");
    const confirm = scope.locator("[data-retest-confirm]"),
      out = scope.locator("[data-retest-output]");
    const [first, extra, third] = sheet([1, 1, 1]).split("\n");
    assert.ok(await focused(baseline));
    assert.ok(await pick.isDisabled());
    await result.locator("[data-replay-filter]").selectOption("recovery");
    assert.ok(await pick.isDisabled());
    await inspect.press("Enter");
    await scope.locator("[data-retest-error=empty]").waitFor();
    assert.ok(await focused(baseline));
    const upload = scope.locator("[data-retest-file=baseline]");
    await upload.setInputFiles(file(Buffer.from([0xff])));
    await scope.locator("[data-retest-error=encoding]").waitFor();
    await upload.setInputFiles(file(third + "\r\n" + first));
    await page.waitForFunction(() =>
      document.querySelector<HTMLTextAreaElement>("[data-retest-input=baseline]")?.value.includes("\n"),
    );
    await other.fill([first, extra, third].join("\n"));
    await inspect.press("Enter");
    await check.waitFor();
    assert.ok(await focused(check));
    assert.equal(await confirm.count(), 0);
    await check.locator("[data-retest-problem=foreign]").press("Enter");
    assert.ok(await focused(other));
    const selected = (element: Locator) =>
      element.evaluate((node: HTMLTextAreaElement) => node.value.slice(node.selectionStart, node.selectionEnd));
    assert.equal(await selected(other), extra);
    await other.fill([first, first].join("\n"));
    await inspect.press("Enter");
    assert.equal(await check.locator("[data-retest-problem=conflict]").count(), 2);
    await other.fill(first);
    assert.equal(await check.count(), 0);
    await inspect.press("Enter");
    assert.equal(await out.count(), 0);
    await confirm.press("Enter");
    assert.equal(await out.locator("[data-retest-group=incomplete]").innerText(), "1");
    await out.locator("[data-retest-source=candidate]").press("Enter");
    assert.equal(await selected(other), "");
    await other.fill(first + "\n" + sheet([1, 1, 0]).split("\n")[2]);
    assert.equal(await out.count(), 0);
    await inspect.press("Enter");
    await confirm.press("Enter");
    const filter = out.locator("[data-retest-filter]");
    await filter.selectOption("repeated");
    assert.equal(await out.locator("[data-retest-row]").getAttribute("data-retest-row"), "3");
    await out.locator("[data-retest-paths] summary").press("Enter");
    assert.match(await out.locator("[data-retest-path=both]").innerText(), /quantity/);
    await out.locator("[data-retest-source=baseline]").press("Enter");
    assert.equal(await selected(baseline), third);
    await other.fill(first + "\n" + third);
    await inspect.press("Enter");
    await confirm.press("Enter");
    await out.waitFor();
    assert.ok(await focused(out));
    assert.equal(await out.locator("[data-retest-group=fixed]").innerText(), "1");
    assert.equal(await out.locator("[data-retest-group=history]").innerText(), "1");
    assert.match(await out.locator("[data-retest-budget]").innerText(), /1 × 2 = 2 .*4/);
    await filter.selectOption("fixed");
    await checkAnalysisPanel(scope, "sparse-retest-" + locale);
    if (locale === "zh-CN") {
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        out.locator("[data-retest-counts]").press("Enter"),
      ]);
      const raw = await readFile(await download.path(), "utf8");
      assert.doesNotMatch(raw, /private|quantity|custom_id|output|path/);
      assert.equal(JSON.parse(raw).selected, 2);
      assert.equal(JSON.parse(raw).pending, 1);
    }
    await out.locator("[data-retest-narrow]").press("Enter");
    assert.ok(await focused(start));
    assert.match(await result.locator("[data-replay-budget]").innerText(), /= 2/);
    await result.locator("[data-replay-undo]").press("Enter");
    assert.match(await result.locator("[data-replay-budget]").innerText(), /= 4/);
    await start.press("Enter");
    assert.equal(await other.inputValue(), "");
    assert.equal(await baseline.inputValue(), "");
    await scope.locator("[data-retest-reset]").press("Enter");
    assert.ok(await focused(start));
    assert.equal(await repeat.inputValue(), sheet([-1, 2, 1], true));
    assert.equal(await refBox.inputValue(), ref.join("\n"));
    await start.press("Enter");
    await candidate.fill(first);
    assert.equal(await scope.count(), 0);
    assert.deepEqual(requests, []);
    await page.close();
  }
  assert.equal(names.size, 5);
});
