import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { chromium, webkit, type Locator } from "playwright";
import { APP_LOCALES } from "@/lib/i18n";
import { createPortablePlan, portableTasks, portableKey } from "@/features/benchmark/portable-sheet";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

const base = process.env.BENCHMARK_BROWSER_BASE_URL ?? "http://127.0.0.1:3011";
const file = (name: string, text: string) => ({ name, mimeType: "application/json", buffer: Buffer.from(text) });
const plan = createPortablePlan(
  {
    scenario: "HiddenDesk",
    draft: null,
    at: null,
    tasks: [
      {
        prompt: "Find the number on the parcel label",
        source: "PrivateLocation",
        exact: false,
        critical: true,
        fields: [
          { key: "code", type: "string", value: "007" },
          { key: "count", type: "number", value: "12" },
        ],
      },
    ],
  },
  [1],
  "en",
  "session991",
);
const good = '{"count":12.0,"code":"007","extra":"PrivateTag"}';
const choice = (content: string) => ({ message: { role: "assistant", content }, finish_reason: "stop" });
const model = "SensitiveRun";
const content = JSON.stringify({ model, choices: [choice("{}"), choice(good)] });

test("43–46 · bind chats, diagnose errors, recover a partial import, share only totals and dispose locally", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const labels = new Set<string>();
  for (const locale of APP_LOCALES) {
    const page = await browser.newPage({
      locale,
      viewport: { width: 320, height: 900 },
      colorScheme: ["ko", "ja", "zh-CN"].includes(locale) ? "dark" : "light",
      reducedMotion: "reduce",
      serviceWorkers: "block",
    });
    page.setDefaultTimeout(25000);
    const unexpected: string[] = [];
    page.on("pageerror", (e) => unexpected.push(e.message));
    page.on("websocket", () => unexpected.push("socket"));
    const sensitive = /SensitiveRun|PrivateTag|PrivateLocation|HiddenDesk|session991|local-response|parcel/;
    await page.addInitScript(
      ({ origin, locale }) => {
        if (location.origin === origin) localStorage.setItem("agent-ui-locale", locale);
      },
      { origin: new URL(base).origin, locale },
    );
    await page.route("**/*", (route) => {
      const req = route.request(),
        url = new URL(req.url());
      if (url.origin === new URL(base).origin && req.method() === "GET" && !sensitive.test(req.url())) {
        if (url.pathname.startsWith("/api/"))
          return route.fulfill({
            json: { targets: [], sessions: [], promptSets: [], regressions: [], variants: {}, destinations: {} },
          });
        return route.continue();
      }
      unexpected.push(req.method());
      return route.abort();
    });
    await page.goto(base + "/benchmarks/upgrade");
    await page.waitForFunction((tag) => document.documentElement.lang === tag, locale);
    await page.waitForLoadState("networkidle");
    const pane = page.locator("[data-extraction]");
    const get = (name: string) => pane.locator("[data-portable-" + name + "]");
    const press = (name: string) => get(name).press("Enter");
    const focus = (node: Locator) => node.and(page.locator(":focus")).waitFor({ state: "attached" });
    await pane.locator(":scope > summary").press("Enter");
    await get("sheet").locator(":scope > summary").press("Enter");
    await pane
      .locator("[data-sheet=file]")
      .setInputFiles([file("tasks.jsonl", portableTasks(plan)), file("key.json", portableKey(plan))]);
    await pane.locator("[data-sheet=begin]").press("Enter");
    await focus(get("review"));
    labels.add(await get("open=A").innerText());
    await press("open=A");
    const input = get("input");
    await input.fill(content + "\n{");
    await press("parse");
    await focus(input);
    await get("error").waitFor();
    assert.equal(
      await input.evaluate((n: HTMLTextAreaElement) => n.value.slice(n.selectionStart, n.selectionEnd)),
      "{",
    );
    await input.fill(content);
    await press("parse");
    await focus(get("preview"));
    const accept = get("accept");
    assert.ok(await accept.isDisabled());
    await get('bind="1"').selectOption(plan.tasks[0].id);
    assert.ok(await accept.isDisabled());
    await get('choice="1"').selectOption("1");
    await get('raw="1"').locator("summary").press("Enter");
    assert.match(await get('raw="1"').innerText(), /12\.0/);
    await checkAnalysisPanel(get("responses=A"), "portable-input-" + locale);
    await press("accept");
    await focus(get("results"));
    assert.equal(await get("tally=A-personal").innerText(), "1 / 1");
    assert.equal(await get("tally=A-strict").innerText(), "0 / 1");
    await get("personal=pass").waitFor();
    await get("strict=fail").waitFor();
    await press("open=B");
    await input.fill(
      [
        JSON.stringify({ model, done: false, message: { role: "assistant", content: '{"code":"007",' } }),
        JSON.stringify({
          model,
          done: true,
          done_reason: "stop",
          message: { role: "assistant", content: '"count":13}' },
        }),
      ].join("\n"),
    );
    await press("parse");
    await get('bind="1"').selectOption(plan.tasks[0].id);
    await press("accept");
    await focus(get("results"));
    assert.equal(await get("tally=B-personal").innerText(), "0 / 1");
    assert.equal(await get("field").isVisible(), false);
    await get("local").locator("summary").press("Enter");
    assert.match(await get("field").innerText(), /count/);
    const original = get("local").locator("pre");
    assert.match(await original.first().innerText(), /12/);
    assert.match(await original.last().innerText(), /13/);
    await pane.locator("[data-history-no-gaps]").waitFor();
    await press("share");
    const totals = await get("scores").locator("pre:visible").last().innerText();
    assert.doesNotMatch(totals, sensitive);
    assert.equal(JSON.parse(totals).history.unresolved, 1);
    const [download] = await Promise.all([page.waitForEvent("download"), press("download")]);
    assert.deepEqual(JSON.parse(await readFile(await download.path(), "utf8")), JSON.parse(totals));
    await checkAnalysisPanel(get("review"), "portable-review-" + locale);
    await press("close");
    await focus(get("stay"));
    await press("stay");
    await focus(get("review"));
    assert.equal(await get("tally=B-strict").innerText(), "0 / 1");
    await press("open=B");
    await page.evaluate(() => {
      const read = Blob.prototype.arrayBuffer;
      Blob.prototype.arrayBuffer = function () {
        return new Promise((resolve) =>
          window.addEventListener("finish-late-response", () => resolve(read.call(this)), { once: true }),
        );
      };
    });
    await get("file").setInputFiles(file("local-response.json", content));
    await get("responses=B").getByRole("status").waitFor();
    await press("cancel");
    await press("open=A");
    await page.evaluate(() => window.dispatchEvent(new Event("finish-late-response")));
    assert.equal(await input.inputValue(), "");
    await press("close");
    await focus(get("stay"));
    await press("exit");
    await focus(get("entry"));
    assert.equal(await get("review").count(), 0);
    const stored = await page.evaluate(() =>
      JSON.stringify([document.body.textContent, location.href, localStorage, sessionStorage]),
    );
    assert.doesNotMatch(stored, sensitive);
    assert.deepEqual(unexpected, []);
    await page.close();
  }
  assert.equal(labels.size, 5);
});
