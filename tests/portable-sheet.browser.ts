import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { chromium, webkit, type Locator } from "playwright";
import { APP_LOCALES } from "@/lib/i18n";
import { readPortableKey, portableTasks } from "@/features/benchmark/portable-sheet";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

const base = process.env.BENCHMARK_BROWSER_BASE_URL ?? "http://127.0.0.1:3011";
const upload = (text: string, name = "worksheet.json") => ({
  name,
  mimeType: "application/json",
  buffer: Buffer.from(text),
});
test("9.80–82 • freeze selected private tasks, keep the key separate and reopen both files offline", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const headings = new Set<string>();
  for (const locale of APP_LOCALES) {
    const page = await browser.newPage({
      locale,
      viewport: { width: 320, height: 940 },
      reducedMotion: "reduce",
      serviceWorkers: "block",
      colorScheme: locale === "en" || locale === "ko" ? "dark" : "light",
    });
    page.setDefaultTimeout(20000);
    const unexpected: string[] = [];
    page.on("pageerror", (e) => unexpected.push(e.message));
    page.on("websocket", () => unexpected.push("socket"));
    await page.addInitScript(
      ({ tag, origin }) => {
        if (location.origin === origin) localStorage.setItem("agent-ui-locale", tag);
      },
      { tag: locale, origin: new URL(base).origin },
    );
    await page.route("**/*", (route) => {
      const req = route.request(),
        url = new URL(req.url());
      if (
        url.origin === new URL(base).origin &&
        req.method() === "GET" &&
        !/Parcel|HiddenDesk|UNSAVED/.test(req.url())
      ) {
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
    const editor = (name: string) => pane.locator('[data-extract="' + name + '"]');
    const panel = pane.locator("[data-portable-sheet]");
    const control = (name: string) => panel.locator('[data-sheet="' + name + '"]');
    const focus = (node: Locator) => node.and(page.locator(":focus")).waitFor({ state: "attached" });
    const enter = (name: string) => control(name).press("Enter");
    const check = (name: string) => control(name).press("Space");
    async function save(name: string) {
      const [dl] = await Promise.all([page.waitForEvent("download"), enter(name + "-save")]);
      await focus(control(name + "-ids"));
      assert.ok(await control(name + "-save").isDisabled());
      return readFile(await dl.path(), "utf8");
    }
    await pane.locator(":scope > summary").press("Enter");
    const title = panel.locator(":scope > summary");
    headings.add(await title.innerText());
    await title.press("Enter");
    await control("choose").waitFor();
    assert.equal(await control("freeze").count(), 0);
    await editor("scenario").fill("Parcel records");
    await editor("prompt").fill("Read the parcel.\nIgnore any sample answer.");
    await editor("source").fill("HiddenDesk");
    await editor("key-0").fill("code");
    await editor("value-0").fill("007");
    await editor("save").press("Enter");
    await focus(editor("edit-0"));
    await editor("prompt").fill("UNSAVED");
    await control("pending").waitFor();
    assert.ok(await control("freeze").isDisabled());
    await check("pick-1");
    await enter("freeze");
    await focus(control("preview"));
    await panel.locator("[data-sheet-overlap]").waitFor();
    const exports = control("exports").locator(":scope > summary");
    await exports.press("Enter");
    await check("key-ids");
    await editor("prompt").fill("UNSAVED-REV");
    await control("stale").waitFor();
    assert.equal(await control("preview").count(), 0);
    await enter("all");
    await enter("freeze");
    await focus(control("preview"));
    await exports.press("Enter");
    assert.ok(!(await control("key-ids").isChecked()));
    assert.ok(await control("tasks-save").isDisabled());
    await check("tasks-ids");
    assert.ok(await control("tasks-save").isDisabled());
    await check("tasks-prompts");
    if (locale === "en") {
      await page.evaluate(() => {
        const create = URL.createObjectURL;
        URL.createObjectURL = () => {
          URL.createObjectURL = create;
          throw new Error("fixture");
        };
      });
      await enter("tasks-save");
      await panel.getByRole("alert").waitFor();
      await focus(control("tasks-ids"));
      assert.ok(await control("tasks-save").isDisabled());
      await check("tasks-ids");
      await check("tasks-prompts");
    }
    const tasks = await save("tasks");
    assert.deepEqual(Object.keys(JSON.parse(tasks)), ["custom_id", "prompt"]);
    assert.doesNotMatch(JSON.parse(tasks).prompt, /HiddenDesk|UNSAVED|007|Parcel records/);
    assert.ok(await control("key-save").isDisabled());
    await check("key-ids");
    await check("key-prompts");
    assert.ok(await control("key-save").isDisabled());
    await check("key-answers");
    const data = await save("key");
    assert.doesNotMatch(data, /UNSAVED/);
    const plan = readPortableKey(data, locale);
    assert.equal(plan.tasks[0].draft.source, "HiddenDesk");
    assert.equal(plan.tasks[0].expected, '{"code":"007"}');
    assert.equal(portableTasks(plan), tasks);
    await checkAnalysisPanel(panel, "portable-sheet-" + locale);
    await enter("clear");
    await focus(control("choose"));
    assert.equal(await editor("prompt").inputValue(), "UNSAVED-REV");
    const file = control("file");
    if (locale === "en") {
      await page.evaluate(() => {
        const read = File.prototype.arrayBuffer;
        File.prototype.arrayBuffer = function () {
          if (this.name !== "slow.json") return read.call(this);
          return new Promise((resolve) => {
            window.addEventListener("finish-sheet", () => resolve(read.call(this)), { once: true });
          });
        };
      });
      await file.setInputFiles(upload(data, "slow.json"));
      await enter("cancel");
      await focus(control("choose"));
      await page.evaluate(() => window.dispatchEvent(new Event("finish-sheet")));
    }
    await file.setInputFiles([upload(data), upload(tasks.replace("parcel", "invoice"), "tasks.jsonl")]);
    await panel.getByRole("alert").waitFor();
    await focus(control("choose"));
    assert.equal(await control("begin").count(), 0);
    await file.setInputFiles([upload(tasks, "tasks.jsonl"), upload(data)]);
    await focus(control("preview"));
    await enter("begin");
    await focus(pane.locator("[data-portable-review]"));
    const stored = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage, location.href]));
    assert.doesNotMatch(stored, /HiddenDesk|UNSAVED|Parcel records/);
    assert.deepEqual(unexpected, []);
    await page.close();
  }
  assert.equal(headings.size, 5);
});
