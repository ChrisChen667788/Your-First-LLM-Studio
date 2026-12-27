import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium, webkit } from "playwright";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

test("3.26.5 / 3.28.5 keyboard recovery preserves local replies and identifies both streaming formats across five locales", async (t) => {
  const engine = process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium;
  const browser = await engine.launch();
  t.after(() => browser.close());
  const base = process.env.BENCHMARK_BROWSER_BASE_URL || "http://127.0.0.1:3011";
  for (const [locale, width] of [
    ["en", 320],
    ["zh-CN", 1300],
    ["zh-TW", 460],
    ["ja", 1100],
    ["ko", 720],
  ] as const) {
    const page = await browser.newPage({
      locale,
      viewport: { width, height: 1000 },
      colorScheme: width < 800 ? "dark" : "light",
      reducedMotion: "reduce",
    });
    page.setDefaultTimeout(14500);
    const errors: string[] = [];
    page.on("pageerror", (e) => {
      errors.push(e.message);
      console.error(e.message);
    });
    await page.route("**/api/**", (route) => {
      const req = route.request();
      if (req.method() !== "GET" || /calendar_lookup|Thursday/i.test(req.url())) errors.push("dispatched");
      return route.fulfill({
        json: {
          ok: true,
          sessions: [],
          targets: [],
          promptSets: [],
          regressions: [],
          variants: {},
          destinations: {},
        },
      });
    });
    await page.goto(base + "/benchmarks/upgrade");
    await page.waitForFunction((l) => document.documentElement.lang === l, locale);
    const panel = page.locator("#tool-replay");
    const summary = panel.locator("summary").first();
    await summary.press("Enter");
    await panel.locator('[data-example="meeting"]').press("Enter");
    const result = (s: string) => panel.locator('[data-tool-change="' + s + '"]');
    await result("fixed").waitFor();
    assert.equal(await panel.locator("[data-trace] pre").count(), 0);
    await page.setViewportSize({
      width,
      height: Math.ceil(await panel.evaluate((n) => n.scrollHeight)) + 420,
    });
    await checkAnalysisPanel(panel, "proposed-tools-" + locale);
    await panel.locator("[data-tool-reveal]").press("Space");
    const a = panel.locator('[data-trace="a"]');
    await a.locator("pre").waitFor();
    assert.match(await a.locator("pre").innerText(), /calendar_lookup/);
    await panel.locator("[data-swap]").press("Enter");
    await result("lost").waitFor();
    assert.equal(await a.locator("pre").count(), 0);
    await panel.locator("[data-tool-share] summary").press("Enter");
    const getting = page.waitForEvent("download");
    await panel.locator("[data-tool-share] button").press("Enter");
    const json = readFileSync(await (await getting).path(), "utf8");
    assert.equal(JSON.parse(json).executed, 0);
    assert.doesNotMatch(json, /Thursday|calendar_lookup|weekday|call_1/);
    await a.locator("button").press("Enter");
    await result("single").waitFor();
    await a.locator("textarea").fill("bad sample");
    await result("unknown").waitFor();
    assert.equal(await panel.locator('[data-example][aria-pressed="true"]').count(), 0);
    await panel.locator('[data-example="none"]').press("Enter");
    assert.equal(await a.locator("textarea").inputValue(), "bad sample");
    const keep = {
      en: "Keep inputs",
      "zh-CN": "保留输入",
      "zh-TW": "保留輸入",
      ja: "入力を保持",
      ko: "입력 유지",
    };
    const controls = panel.locator('textarea, input:not([type="checkbox"])');
    const readDraft = () => controls.evaluateAll((el) => el.map((n) => (n as HTMLInputElement).value));
    const draft = await readDraft();
    await panel.getByRole("button", { name: keep[locale], exact: true }).press("Enter");
    await panel.locator("[data-accept-example]").waitFor({ state: "detached" });
    assert.deepEqual(await readDraft(), draft);
    assert.equal(await a.locator("textarea").inputValue(), "bad sample");
    await result("unknown").waitFor();
    await panel.locator('[data-example="none"]').press("Enter");
    await panel.locator("[data-accept-example]").press("Enter");
    await result("lost").waitFor();
    await panel.locator('[data-example="protocol"]').press("Enter");
    await result("both").waitFor();
    const b = panel.locator('[data-trace="b"]');
    const calls = { en: "Calls", "zh-CN": "调用", "zh-TW": "呼叫", ja: "呼び出し", ko: "호출" };
    const empty = { en: "Text None", "zh-CN": "正文 无", "zh-TW": "正文 無", ja: "本文 なし", ko: "본문 없음" };
    const label = (kind: string) => kind + " · " + calls[locale] + " 1 · " + empty[locale];
    await a.getByText(label("Chat Completions")).waitFor();
    await b.getByText(label("Ollama")).waitFor();
    const chat = JSON.parse(await a.locator("textarea").inputValue());
    const native = JSON.parse(await b.locator("textarea").inputValue());
    const firstCall = chat.choices[0].message.tool_calls[0];
    const chunk = (delta: unknown, finish_reason: string | null) =>
      "data: " + JSON.stringify({ id: "local", choices: [{ index: 0, delta, finish_reason }] });
    const sse = [
      chunk({ tool_calls: [{ ...firstCall, index: 0 }] }, null),
      chunk({}, "tool_calls"),
      "data: [DONE]",
      "",
    ].join("\n\n");
    const ndjson = [
      JSON.stringify({ model: "local", message: native.message, done: false }),
      JSON.stringify({ model: "local", done: true, done_reason: "stop" }),
    ].join("\n");
    await a.locator("textarea").fill(sse);
    await b.locator("textarea").fill(ndjson);
    await a.getByText(label("SSE")).waitFor();
    await b.getByText(label("Ollama NDJSON")).waitFor();
    await result("both").waitFor();
    await panel.locator("[data-swap]").press("Enter");
    await b.getByText(label("SSE")).waitFor();
    await a.getByText(label("Ollama NDJSON")).waitFor();
    await result("both").waitFor();
    await panel.locator("[data-tool-args]").fill("{");
    await panel.getByRole("alert").waitFor();
    await summary.press("Enter");
    await panel.locator("[data-tool-replay]").waitFor({ state: "detached" });
    await summary.press("Enter");
    assert.equal(await a.locator("textarea").inputValue(), "");
    assert.deepEqual(errors, []);
    await page.close();
  }
});

async function openToolFixture(t: import("node:test").TestContext) {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "zh-CN", viewport: { width: 460, height: 950 } });
  page.setDefaultTimeout(15000);
  const writes: string[] = [];
  await page.route("**/api/**", (route) => {
    if (route.request().method() !== "GET") writes.push(route.request().method());
    return route.fulfill({
      json: {
        ok: true,
        targets: [],
        sessions: [],
        regressions: [],
        promptSets: [],
        variants: {},
        destinations: {},
      },
    });
  });
  await page.goto(
    new URL("/benchmarks/upgrade", process.env.BENCHMARK_BROWSER_BASE_URL || "http://127.0.0.1:3011").href,
  );
  const panel = page.locator("#tool-replay");
  await panel.locator("summary").first().press("Enter");
  await panel.locator('[data-example="protocol"]').press("Enter");
  await panel.locator('[data-tool-change="both"]').waitFor();
  return { panel, writes };
}

test("3.27.5 reset returns responses, expectations and disclosure controls to their initial state", async (t) => {
  const { panel, writes } = await openToolFixture(t);
  const count = panel.locator("[data-expected-count]");
  const exact = panel.getByRole("checkbox", { name: "拒绝多余字段" });
  const filter = panel.getByRole("checkbox", { name: "只看异常调用" });
  const reveal = panel.locator("[data-tool-reveal]");
  await count.fill("2");
  await exact.press("Space");
  await filter.press("Space");
  await reveal.press("Space");
  assert.ok((await reveal.isChecked()) && (await filter.isChecked()) && !(await exact.isChecked()));
  await panel.getByRole("button", { name: "重置全部" }).press("Enter");
  assert.equal(await count.inputValue(), "1");
  assert.equal(await panel.getByPlaceholder("calendar_lookup").inputValue(), "");
  assert.equal(await panel.locator("[data-tool-args]").inputValue(), "{}");
  for (const side of ["a", "b"])
    assert.equal(await panel.locator('[data-trace="' + side + '"] textarea').inputValue(), "");
  assert.ok(await exact.isChecked());
  assert.ok(!(await reveal.isChecked()) && !(await filter.isChecked()) && (await reveal.isDisabled()));
  assert.equal(await panel.locator("[data-tool-change]").count(), 0);
  assert.deepEqual(writes, []);
});

test("3.28.2 filter retains duplicates and failed calls, preserves original numbering and the whole-response verdict", async (t) => {
  const { panel, writes } = await openToolFixture(t);
  const a = panel.locator('[data-trace="a"]');
  const answer = a.locator("textarea");
  const source = JSON.parse(await answer.inputValue());
  const calls = source.choices[0].message.tool_calls;
  calls.push(
    { ...calls[0], id: "call_2" },
    { ...calls[0], id: "call_3", function: { ...calls[0].function, name: "different" } },
  );
  await answer.fill(JSON.stringify(source));
  await a.locator("li").nth(2).waitFor();
  await panel.locator("[data-tool-share] summary").press("Enter");
  const summary = panel.locator("[data-tool-share] pre");
  const before = await summary.innerText();
  const totals = JSON.parse(before);
  assert.deepEqual(
    [totals.a.calls, totals.a.duplicates, totals.a.nameMismatches, totals.a.countMismatch],
    [3, 1, 1, 1],
  );
  await panel.getByRole("checkbox", { name: "只看异常调用" }).press("Space");
  const rows = await a.locator("li").allInnerTexts();
  assert.equal(rows.length, 2);
  assert.match(rows[0], /^#2\b.*重复调用/);
  assert.match(rows[1], /^#3\b.*名称不符/);
  assert.equal(await panel.locator('[data-trace="b"] li').count(), 0);
  assert.equal(await summary.innerText(), before);
  assert.equal(await panel.locator('[data-tool-change="fixed"]').count(), 1);
  assert.deepEqual(writes, []);
});
