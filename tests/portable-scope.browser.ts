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

test("01–10/21–25/45–47 · change locale mid-budget, isolate mismatches and undo scoped imports by keyboard", async (t) => {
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
    page.setDefaultTimeout(35000);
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

    const plan = fixture(locale === "en" ? "ja" : "en");
    const scope = pane.locator("[data-scope]"),
      f = (name: string) => scope.locator("[data-scope-" + name + "]");
    const focus = (node: Locator) => node.and(page.locator(":focus")).waitFor({ state: "attached" });
    const enter = (name: string) => f(name).press("Enter");
    const store = async (name: string) => {
      const [d] = await Promise.all([page.waitForEvent("download"), enter(name)]);
      return readFile(await d.path(), "utf8");
    };
    await pane.locator(":scope > summary").press("Enter");
    await get("sheet").locator(":scope > summary").press("Enter");
    await pane
      .locator("[data-sheet=file]")
      .setInputFiles([file("private.json", portableKey(plan)), file("tasks.jsonl", portableTasks(plan))]);
    await pane.locator("[data-sheet=begin]").press("Enter");
    await focus(get("review"));
    for (const side of ["A", "B"]) {
      await get("open=" + side).press("Enter");
      const raw = plan.tasks
        .map((task, i) =>
          JSON.stringify({
            custom_id: task.id,
            status: "complete",
            output:
              side === "B"
                ? task.expected
                : i
                  ? JSON.stringify({ [key]: "wrong" })
                  : "```json\n" + task.expected + "\n```",
          }),
        )
        .join("\n");
      await get("input").fill(raw);
      await get("parse").press("Enter");
      await get("accept").press("Enter");
      await focus(get("results"));
    }
    await scope.locator(":scope > summary").press("Enter");
    labels.add(await scope.locator(":scope > summary").innerText());
    assert.equal(await f("raw").innerText(), "2 / 4");
    assert.equal(await f("after").innerText(), "2 / 4");
    await f("kind=fence").press("Space");
    assert.equal(await f("after").innerText(), "3 / 4");
    assert.equal(await f("official").innerText(), "2");
    assert.ok(!(await f('pick="1"').isChecked()));
    assert.equal(await f('row="2"').getAttribute("data-scope-row"), "2");
    await f('pick="1"').press("Space");
    await f("limit").selectOption("2");
    assert.ok(await f("lock").isDisabled());
    assert.match(await f("over").innerText(), /2$/);
    await enter("suggest");
    await f("side").selectOption("B");
    assert.match(await f("budget").innerText(), /A × 0 \+ B × 1/);
    await f("side").selectOption("both");
    assert.match(await f("budget").innerText(), /A × 1 \+ B × 1/);
    const before = await f("budget").innerText();
    if (locale === "zh-CN") {
      const select = page.locator(".desk-language select").first();
      await select.selectOption("ja", { force: true });
      await page.waitForFunction(() => document.documentElement.lang === "ja");
      assert.ok(await f("kind=fence").isChecked());
      assert.match(await f("budget").innerText(), /A × 1 \+ B × 1/);
      await select.selectOption(locale, { force: true });
      await page.waitForFunction(() => document.documentElement.lang === "zh-CN");
      assert.equal(await f("budget").innerText(), before);
    }
    await enter("lock");
    await focus(f("notice"));
    assert.equal(await get("open=A").count(), 0);
    assert.ok(await f("save").isDisabled());
    await f("allow").press("Space");
    const manifest = await store("save");
    assert.doesNotMatch(manifest, sensitive);
    const token = JSON.parse(manifest);
    assert.deepEqual(token.A, [2]);
    assert.deepEqual(token.B, [2]);
    const exported = JSON.parse(await store('task="1"'));
    assert.deepEqual(exported, { custom_id: plan.tasks[1].id, prompt: plan.tasks[1].prompt });
    await enter("end");
    await focus(scope.locator(":scope > summary"));
    await f("file").setInputFiles(file("restore.json", manifest));
    await focus(f("notice"));
    await enter("lock");
    assert.ok(await f("save").isDisabled());
    const result = {
      ...exported,
      scope: token.scope,
      side: "A",
      reply: { output: plan.tasks[1].expected, status: "complete" },
    };
    async function receive(row: unknown) {
      await f("return").setInputFiles(file("HiddenQuestion.jsonl", JSON.stringify(row)));
      await focus(f("feedback"));
    }
    await receive({ ...result, prompt: "Changed" });
    await f("error=prompt").waitFor();
    assert.doesNotMatch(await scope.innerText(), sensitive);
    await receive({ ...result, custom_id: plan.tasks[0].id });
    await f("error=outside").waitFor();
    assert.equal(await f("left").innerText(), "2");
    await receive(result);
    assert.ok(await f("accept").isDisabled());
    await f("manual").press("Space");
    await enter("accept");
    await f("done").waitFor();
    assert.equal(await f("left").innerText(), "1");
    assert.match(await f("remaining").innerText(), /A × 0 \+ B × 1/);
    assert.equal(await scope.locator("[data-scope-task]").count(), 1);
    assert.match(await f('task="1"').innerText(), /B · #2/);
    assert.equal(JSON.parse((await f("inbox").locator("details pre").textContent())!).side, "B");
    assert.equal(await get("tally=A-personal").innerText(), "1 / 3");
    await receive(result);
    await f("error=filled").waitFor();
    await checkAnalysisPanel(scope, "portable-scope-" + locale);
    await pane.locator("[data-queue-undo]").press("Enter");
    await focus(get("review"));
    assert.equal(await f("left").innerText(), "2");
    assert.equal(await scope.locator("[data-scope-task]").count(), 2);
    assert.match(await f("remaining").innerText(), /A × 1 \+ B × 1/);
    assert.equal(await get("tally=A-personal").innerText(), "0 / 2");
    await enter("end");
    await focus(scope.locator(":scope > summary"));
    assert.deepEqual(unexpected, []);
    await page.close();
  }
  assert.equal(labels.size, 5);
});
