import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium, webkit, type Locator } from "playwright";
import { APP_LOCALES } from "@/lib/i18n";
import { createPortablePlan, portableTasks, portableKey } from "@/features/benchmark/portable-sheet";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

const base = process.env.BENCHMARK_BROWSER_BASE_URL ?? "http://127.0.0.1:3011";
const file = (name: string, text: string) => ({ name, mimeType: "application/json", buffer: Buffer.from(text) });

const key = "PrivateKey" + "x".repeat(43) + "/~末";
const sensitive = /PrivateKey|HiddenDesk|HiddenAnswer|HiddenRun|HiddenModel|HiddenQuestion|return997|unrelated997/;
function fixture(language: "ja" | "en", batch = "return997", changed = false) {
  return createPortablePlan(
    {
      scenario: "HiddenDesk",
      draft: null,
      at: null,
      tasks: [1, 2].map((line) => ({
        source: "HiddenDesk",
        prompt: "HiddenQuestion " + line,
        critical: line === 2,
        exact: line === 2 || changed,
        fields: [{ key, type: "string", value: "HiddenAnswer" + line }],
      })),
    },
    [1, 2],
    language,
    batch,
  );
}

test("36–47 · private checklist, changed rules, explicit reuse, masking and keyboard recovery", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  const tabToButton = browser.browserType() === webkit && process.platform === "darwin" ? "Alt+Tab" : "Tab";
  t.after(() => browser.close());
  const labels = new Set<string>();
  for (const locale of APP_LOCALES) {
    const page = await browser.newPage({
      viewport: { width: 320, height: 920 },
      locale,
      colorScheme: ["ko", "ja"].includes(locale) ? "dark" : "light",
      reducedMotion: "reduce",
      serviceWorkers: "block",
    });
    const unexpected: string[] = [];
    page.setDefaultTimeout(25000);
    page.on("pageerror", (e) => unexpected.push(e.message));
    page.on("websocket", () => unexpected.push("socket"));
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
    await page.waitForFunction((s) => document.documentElement.lang === s, locale);
    await page.waitForLoadState("networkidle");
    const pane = page.locator("[data-extraction]");
    const get = (s: string) => pane.locator("[data-portable-" + s + "]");
    const fix = (s: string) => pane.locator("[data-repair-" + s + "]");

    const note = (name: string) => pane.locator("[data-reminder-" + name + "]");
    const sheet = (name: string) => pane.locator("[data-sheet=" + name + "]");
    const focus = (node: Locator) => node.and(page.locator(":focus")).waitFor({ state: "attached" });
    const press = (name: string) => get(name).press("Enter");
    const reminders = pane.locator("[data-reminders]");
    const openNotes = () => reminders.locator("summary").press("Enter");
    const openSheet = () => get("sheet").locator(":scope > summary").press("Enter");
    const scenario = pane.locator("[data-extract=scenario]");
    const language = locale === "en" ? "ja" : "en";
    const plan = fixture(language);
    const answer = plan.tasks[1];
    const fenced = "```json\n" + answer.expected + "\n```";
    const input = JSON.stringify({
      custom_id: answer.id,
      status: "complete",
      output: fenced,
      model: "HiddenModel",
      id: "HiddenRun",
    });
    async function load(set: typeof plan, list?: string) {
      await sheet("file").setInputFiles([
        ...(list ? [file("review-list.json", list)] : []),
        file("key.json", portableKey(set)),
        file("tasks.jsonl", portableTasks(set)),
      ]);
    }
    async function begin() {
      await sheet("begin").press("Enter");
      await focus(get("review"));
      assert.match(await get("review").innerText(), new RegExp("· " + language + " · 2"));
    }
    async function read(side: "A" | "B") {
      await press("open=" + side);
      await get("input").fill(input + "\n{");
      await press("parse");
      await get("error").waitFor();
      await focus(get("input"));
      assert.equal(
        await get("input").evaluate((el: HTMLTextAreaElement) => el.value.slice(el.selectionStart, el.selectionEnd)),
        "{",
      );
      await get("input").fill(input);
      await press("parse");
      await press("accept");
      await focus(get("results"));
      assert.equal(await get("tally=" + side + "-personal").innerText(), "0 / 1");
      await fix("open").press("Enter");
      await fix("after=fail").waitFor();
      assert.equal(await fix("kind=fence").isChecked(), false);
    }
    async function leave() {
      await press("close");
      await focus(get("stay"));
      await page.keyboard.press(tabToButton);
      await focus(get("exit"));
      await page.keyboard.press("Enter");
      await focus(get("entry"));
      assert.equal(await scenario.inputValue(), "Editor kept");
    }
    await pane.locator(":scope > summary").press("Enter");
    await scenario.fill("Editor kept");
    await openSheet();
    await load(plan);
    await begin();
    assert.equal(await note("prior").count(), 0);
    await read("A");
    assert.equal(await fix("reuse").count(), 0);
    await fix("kind=fence").press("Space");
    await fix("after=pass").waitFor();
    await openNotes();
    labels.add(await reminders.locator("summary").innerText());
    assert.ok(await note("allow").isDisabled());
    await note('reason="2"').selectOption("format");
    await note("allow").press("Space");
    assert.ok(await note("save").isEnabled());
    await note('reason="1"').selectOption("missing");
    assert.ok(await note("save").isDisabled());
    await note("allow").press("Space");
    await fix("kind=order").press("Space");
    assert.ok(await note("save").isDisabled());
    await fix("kind=order").press("Space");
    assert.ok(await note("save").isDisabled());
    await press("close");
    await focus(get("stay"));
    assert.match(await note("unsaved").innerText(), / 2 · .* 1$/);
    await page.keyboard.press("Enter");
    await focus(get("review"));
    assert.equal(await note('reason="2"').inputValue(), "format");
    await note("allow").press("Space");
    await page.keyboard.press(tabToButton);
    await focus(note("save"));
    const [download] = await Promise.all([page.waitForEvent("download"), page.keyboard.press("Enter")]);
    await focus(note("allow"));
    assert.ok(await note("save").isDisabled());
    const list = await readFile(await download.path(), "utf8");
    assert.doesNotMatch(list, sensitive);
    const data = JSON.parse(list);
    assert.deepEqual(Object.keys(data).sort(), ["entries", "format", "scope"]);
    assert.equal(data.format, "studio.task-reminders.v1");
    assert.match(data.scope, /^[0-9a-f]{64}$/);
    assert.deepEqual(data.entries, [
      { line: 1, reason: "missing", try: [], rule: data.entries[0].rule },
      { line: 2, reason: "format", try: ["fence"], rule: data.entries[1].rule },
    ]);
    for (const entry of data.entries) assert.match(entry.rule, /^[0-9a-f]{64}$/);
    await leave();
    await openSheet();
    await load(fixture(language, "unrelated997"), list);
    await get("sheet").getByRole("alert").waitFor();
    await focus(sheet("choose"));
    assert.equal(await sheet("begin").count(), 0);
    assert.equal(await scenario.inputValue(), "Editor kept");
    await load(fixture(language, "return997", true), list);
    await focus(sheet("preview"));
    assert.match(await note("preview").innerText(), /· 1$/);
    assert.match(await note("drift").innerText(), /· #1$/);
    await begin();
    assert.match(await note("prior").innerText(), /#2 .*#1$/);
    await openNotes();
    assert.equal(await pane.locator("[data-reminder-row]").first().getAttribute("data-reminder-row"), "2");
    assert.equal(await note('reason="1"').inputValue(), "");
    assert.equal(await note('reason="2"').inputValue(), "format");
    assert.doesNotMatch(await reminders.innerText(), sensitive);
    await checkAnalysisPanel(reminders, "portable-reminders-" + locale);
    await read("B");
    await fix("reuse").press("Enter");
    await fix("after=pass").waitFor();
    assert.equal(await fix("kind=fence").isChecked(), true);
    assert.deepEqual(JSON.parse(await fix("preview").innerText()), { [key]: "HiddenAnswer2" });
    await get("local").locator("summary").press("Enter");
    assert.equal(await get("local").locator("pre").last().innerText(), fenced);
    await press("share");
    const totals = await get("scores").locator("pre:visible").last().innerText();
    assert.doesNotMatch(totals, sensitive);
    assert.equal(JSON.parse(totals).B.personal.passed, 0);
    const mask = pane.locator("[data-privacy-mask]");
    await mask.press("Enter");
    await focus(mask);
    await pane.locator("[data-privacy-counts]").waitFor();
    assert.match(await get("review").innerText(), /B · 0 \/ 1/);
    assert.doesNotMatch(await get("review").innerText(), sensitive);
    assert.ok(await pane.locator("[data-privacy-private]").isHidden());
    await checkAnalysisPanel(get("review"), "portable-counts-" + locale);
    await mask.press("Enter");
    await fix("after=pass").waitFor();
    await pane.locator("[data-queue-undo]").press("Enter");
    await focus(get("review"));
    assert.equal(await get("scores").count(), 0);
    assert.equal(await note('reason="2"').inputValue(), "format");
    await leave();
    assert.doesNotMatch(
      await page.evaluate(() =>
        JSON.stringify([document.body.textContent, location.href, localStorage, sessionStorage]),
      ),
      sensitive,
    );
    assert.deepEqual(unexpected, []);
    await page.close();
  }
  assert.equal(labels.size, 5);
});
