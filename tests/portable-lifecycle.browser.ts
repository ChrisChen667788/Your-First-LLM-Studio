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

test("9.107 · defer, confirm, archive, recover and prioritize a recurring failure with the keyboard", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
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
    const life = (name: string, line = 2) => pane.locator("[data-life-" + name + '="' + line + '"]');

    const note = (name: string) => pane.locator("[data-reminder-" + name + "]");
    const sheet = (name: string) => pane.locator("[data-sheet=" + name + "]");
    const focus = (node: Locator) => node.and(page.locator(":focus")).waitFor({ state: "attached" });
    const press = (name: string) => get(name).press("Enter");
    const reminders = pane.locator("[data-reminders]");
    const openNotes = () => reminders.locator("summary").press("Enter");
    const openSheet = () => get("sheet").locator(":scope > summary").press("Enter");
    const language = locale === "en" ? "ja" : "en";
    const plan = fixture(language);
    const answer = plan.tasks[1];
    async function load(list?: string) {
      await openSheet();
      await sheet("file").setInputFiles([
        ...(list ? [file("list.json", list)] : []),
        file("key.json", portableKey(plan)),
      ]);
      await sheet("begin").press("Enter");
      await focus(get("review"));
      await openNotes();
    }
    async function importB(pass: boolean) {
      await press("open=B");
      await get("input").fill(
        JSON.stringify({
          custom_id: answer.id,
          id: pass ? "HiddenRun2" : "HiddenRun1",
          model: pass ? "HiddenModel1" : "HiddenModel2",
          status: "complete",
          output: pass ? answer.expected : "{}",
          studio: { runId: "HiddenRun", round: pass ? 2 : 1, mode: "prompt", template: "plain", cache: "miss" },
        }),
      );
      await press("parse");
      await press("accept");
      await focus(get("results"));
      assert.equal(await get("tally=B-personal").innerText(), pass ? "1 / 1" : "0 / 1");
    }
    const order = () =>
      reminders.locator("[data-reminder-row]").evaluateAll((el) => el.map((n) => n.getAttribute("data-reminder-row")));
    async function leave() {
      await press("close");
      await focus(get("stay"));
      await press("exit");
      await focus(get("entry"));
    }
    await pane.locator(":scope > summary").press("Enter");
    await load();
    await note('reason="1"').selectOption("missing");
    await note('reason="2"').selectOption("value");
    assert.equal(await life("keep", 1).count(), 0);
    assert.ok(await life("resolve").isDisabled());
    await life("defer", 1).press("Enter");
    await focus(life("defer", 1));
    assert.deepEqual(await order(), ["2", "1"]);
    await note("allow").press("Space");
    await life("keep").press("Space");
    await focus(life("keep"));
    assert.ok(await note("save").isDisabled());
    await importB(true);
    await life("resolve").press("Enter");
    await focus(life("defer"));
    assert.match(await life("record").innerText(), / 2$/);
    await life("archive").press("Enter");
    await focus(life("archive"));
    assert.deepEqual(await order(), ["1", "2"]);
    await life("archive").press("Enter");
    await focus(life("archive"));
    assert.deepEqual(await order(), ["2", "1"]);
    assert.ok(await life("keep").isChecked());
    assert.equal(await note('reason="2"').inputValue(), "value");
    assert.match(await life("record").innerText(), / 2$/);
    assert.equal(await get("tally=B-personal").innerText(), "1 / 1");
    await note("allow").press("Space");
    const [download] = await Promise.all([page.waitForEvent("download"), note("save").press("Enter")]);
    await focus(note("allow"));
    const list = await readFile(await download.path(), "utf8");
    assert.doesNotMatch(list, sensitive);
    const saved = JSON.parse(list);
    assert.equal(saved.format, "studio.task-reminders.v2");
    assert.equal(saved.entries[0].review.deferred, true);
    assert.equal(saved.entries[1].review.resolved, 2);
    await pane.locator("[data-queue-undo]").press("Enter");
    await focus(get("review"));
    assert.equal(await life("record").count(), 0);
    assert.ok(await life("keep").isChecked());
    await leave();
    await load(list);
    assert.ok(await life("keep").isChecked());
    await life("keep").press("Space");
    await life("defer", 1).press("Enter");
    assert.deepEqual(await order(), ["1", "2"]);
    await importB(false);
    assert.deepEqual(await order(), ["2", "1"]);
    labels.add(await life("recurred").innerText());
    assert.equal(await get("tally=B-personal").innerText(), "0 / 1");
    assert.doesNotMatch(await reminders.innerText(), sensitive);
    await checkAnalysisPanel(reminders, "portable-lifecycle-" + locale);
    await note('reason="2"').selectOption("");
    assert.equal(await life("record").count(), 0);
    await note('reason="2"').selectOption("history");
    assert.equal(await life("record").count(), 0);
    await leave();
    assert.deepEqual(unexpected, []);
    await page.close();
  }
  assert.equal(labels.size, 5);
});
