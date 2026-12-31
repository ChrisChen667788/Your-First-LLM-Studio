import { readFile } from "node:fs/promises";
import test from "node:test";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { APP_LOCALES } from "@/lib/i18n";
import { exampleRules } from "@/features/benchmark/recheck-rules";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";
import { sourceA, sourceB, exampleMessages, exampleTime, profile } from "./fixtures/recheck-sample";

const base = process.env.BENCHMARK_BROWSER_BASE_URL ?? "http://127.0.0.1:3011";
const interrupted = JSON.stringify({ messages: exampleMessages().messages.slice(0, 2) });
const report = JSON.stringify({
  results: {
    version: 3,
    results: [
      {
        testIdx: 0,
        promptIdx: 0,
        gradingResult: { componentResults: [{ assertion: { type: "is-valid-openai-tools-call" }, pass: true }] },
      },
      { testIdx: 1, promptIdx: 1, score: 1, success: true },
    ],
  },
});

test("9.199 · reopen tool traces locally, locate missing results, regrade and verify by keyboard", async (t) => {
  assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/);
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  await t.test("Enter before hydration opens both existing panels", async (journey) => {
    const page = await browser.newPage({ viewport: { width: 460, height: 950 }, serviceWorkers: "block" });
    journey.after(() => page.close());
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    await page.route("**/*", async (route) => {
      const req = route.request(),
        url = new URL(req.url());
      if (url.origin !== base || req.method() !== "GET") return route.abort();
      if (req.resourceType() === "script") await gate;
      if (url.pathname.startsWith("/api/"))
        return route.fulfill({
          json: { targets: [], sessions: [], regressions: [], variants: {}, promptSets: [], destinations: {} },
        });
      return route.continue();
    });
    try {
      await page.goto(base + "/benchmarks/upgrade", { waitUntil: "commit" });
      for (const id of ["tool-replay", "response-check"]) {
        await page.locator("#" + id + ">summary").press("Enter");
        await page.locator("#" + id + "[open]").waitFor();
      }
      await page.evaluate(
        () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
      );
    } finally {
      release();
    }
    await page.locator("[data-tool-replay]").waitFor({ timeout: 10000 });
    await page.locator("[data-recheck]").waitFor({ timeout: 10000 });
  });
  const titles = new Set<string>();
  for (const locale of APP_LOCALES)
    await t.test(locale, { timeout: 125000 }, async (journey) => {
      const page = await browser.newPage({
        locale,
        viewport: { width: 320, height: 920 },
        colorScheme: ["ko", "ja"].includes(locale) ? "dark" : "light",
        reducedMotion: "reduce",
        serviceWorkers: "block",
      });
      journey.after(() => page.close());
      page.setDefaultTimeout(8000);
      const errors: string[] = [];
      let armed = false;
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("websocket", () => errors.push("socket"));
      await page.addInitScript((l) => localStorage.setItem("agent-ui-locale", l), locale);
      await page.route("**/*", async (route) => {
        const req = route.request(),
          url = new URL(req.url());
        if (armed || url.origin !== base || req.method() !== "GET") {
          errors.push(req.method() + " " + url.pathname);
          return route.abort();
        }
        return url.pathname.startsWith("/api/")
          ? route.fulfill({
              json: { targets: [], sessions: [], promptSets: [], regressions: [], variants: {}, destinations: {} },
            })
          : route.continue();
      });
      const loc = (k: string) => page.locator("[data-" + k + "]"),
        key = (k: string) => loc(k).press("Enter"),
        open = (k: string) => loc(k).locator(":scope > summary").press("Enter"),
        focus = (k: string) => page.locator("[data-" + k + "]:focus").waitFor(),
        panel = (k: string) => checkAnalysisPanel(loc(k), locale + "-" + k);
      async function pick(k: string, raw: string) {
        const [picker] = await Promise.all([page.waitForEvent("filechooser"), key(k)]);
        await picker.setFiles({ name: "same.json", mimeType: "application/json", buffer: Buffer.from(raw) });
      }
      async function download(k: string) {
        const [d] = await Promise.all([page.waitForEvent("download"), key(k)]);
        return readFile(await d.path(), "utf8");
      }
      async function confirmPair() {
        await loc("review-fair=false").waitFor();
        await loc("review-task").press("Space");
        await loc("review-alias").press("Space");
        await loc("review-fair=true").waitFor();
      }
      await page.goto(base + "/benchmarks/upgrade", { waitUntil: "networkidle" });
      await page.locator("#response-check>summary").press("Enter");
      await open("recheck");
      await loc("review-open=A").waitFor();
      await page.waitForLoadState("networkidle");
      armed = true;
      titles.add(await loc("recheck").locator(":scope > summary").innerText());
      await page.evaluate(() => {
        const read = Blob.prototype.arrayBuffer;
        Blob.prototype.arrayBuffer = async function () {
          Blob.prototype.arrayBuffer = read;
          await new Promise<void>((done) => window.addEventListener("release", () => done(), { once: true }));
          return read.call(this);
        };
      });
      await pick("review-open=A", sourceB);
      await loc("review-status=loading").waitFor();
      await pick("review-open=A", interrupted);
      await focus("review-status=confirmed");
      await page.evaluate(() => window.dispatchEvent(new Event("release")));
      await loc("review-stage=missing").waitFor();
      await key("review-locate=A");
      await focus("review-issue=A");
      await page.keyboard.press("Escape");
      await focus("review-locate=A");
      await panel("recheck");
      await pick("review-config=A", JSON.stringify(profile()));
      await focus("review-status=preview");
      await key("review-apply");
      await loc("review-policy=auto").waitFor();
      await key("review-undo");
      await loc("review-config=A").waitFor();
      await pick("review-open=A", sourceA);
      await loc("review-change").waitFor();
      await key("review-cancel");
      await loc("review-stage=missing").waitFor();
      await pick("review-open=A", sourceA);
      await key("review-apply");
      await loc("review-stage=answered").waitFor();
      assert.doesNotMatch((await loc("review-side=A").textContent()) ?? "", /LOCAL_TEST_ONLY|0012/);
      await open("rule");
      await key("rule-example");
      await key("rule-save");
      await loc("rule-verdict=A").waitFor();
      await open("rule");
      await open("recheck-time");
      await pick("tool-clock-open=A", exampleTime(sourceA));
      await loc("tool-ms=host").waitFor();
      assert.equal(await loc("tool-ms=host").innerText(), "43 ms");
      await panel("recheck-time");
      await open("recheck-time");
      await pick("review-open=B", sourceB);
      await open("review-changes");
      await confirmPair();
      await panel("recheck");
      await open("rule");
      assert.match(await loc("rule-first").innerText(), /sku/);
      await open("rule-issues=A");
      await open("rule-external");
      await pick("rule-open", report);
      for (const k of ["schema", "unscoped"]) assert.equal(await loc("rule-check=" + k).innerText(), "1");
      await loc("rule-input").fill('{"steps":[]}');
      await key("rule-save");
      await key("rule-undo");
      await loc("rule-first").waitFor();
      await panel("rule");
      await open("rule");
      await open("review-carry");
      const counts = await download("review-export");
      assert.equal(JSON.parse(counts).format, "studio.tool-counts.v1");
      assert.doesNotMatch(counts, /lookup|local-1|0032|sku|LOCAL_TEST_ONLY|reserve/i);
      await open("review-template");
      const draft = await download("review-save-rules");
      assert.equal(JSON.parse(draft).draft, true);
      assert.doesNotMatch(draft, /0032|0012|sku|lookup|reserve|LOCAL_TEST_ONLY/i);
      await panel("review-carry");
      await loc("review-exact").press("Space");
      const exact = await download("review-save-rules");
      assert.equal(exact, exampleRules);
      const link = await download("review-link");
      assert.doesNotMatch(link, /LOCAL_TEST_ONLY|lookup|reserve|local-1/);
      await open("recheck");
      await loc("review-workspace").waitFor({ state: "detached" });
      await open("recheck");
      await pick("review-open=A", sourceA);
      await loc("review-stage=answered").waitFor();
      await pick("review-open=B", sourceB);
      await confirmPair();
      await open("review-carry");
      await pick("review-verify", link);
      await loc("review-match=false").waitFor();
      await pick("review-load-rules", exact);
      await key("review-apply-rules");
      await open("review-carry");
      await pick("review-verify", link);
      await loc("review-match=true").waitFor();
      await pick("review-open=B", '{"format":"unsupported","events":[]}');
      await key("review-apply");
      await loc("review-stage=invalid").waitFor();
      await key("review-undo");
      await loc("review-alias").waitFor();
      assert.equal(await loc("review-alias").isChecked(), false);
      await pick("review-open=B", JSON.stringify({ ...exampleMessages(), tool_choice: "none" }));
      await key("review-apply");
      await loc("review-policy-issue=disabled").waitFor();
      await key("review-clear");
      await focus("review-status=cleared");
      assert.equal(await loc("review-call").count(), 0);
      assert.equal(await loc("rule").count(), 0);
      assert.equal(
        await page.evaluate(() => JSON.stringify([sessionStorage, localStorage]).includes("LOCAL_TEST_ONLY")),
        false,
      );
      assert.deepEqual(errors, []);
    });
  assert.equal(titles.size, APP_LOCALES.length);
});
