import test from "node:test";
import { createHash } from "node:crypto";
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

test("9.169 · time, recover, compare, match, change files, cancel, undo and inspect existing data by keyboard in five locales", async (t) => {
  const labels = new Set<string>();
  for (const locale of APP_LOCALES) {
    await t.test(locale, { timeout: 240000 }, async (journey) => {
      const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
      journey.after(() => browser.close());
      const context = await browser.newContext({
        viewport: { width: 320, height: 920 },
        locale,
        colorScheme: ["ko", "ja"].includes(locale) ? "dark" : "light",
        reducedMotion: "reduce",
        serviceWorkers: "block",
      });
      const page = await context.newPage();
      const unexpected: string[] = [];
      page.setDefaultTimeout(75000);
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
      await pane.locator(":scope > summary").press("Enter");
      await get("sheet").locator(":scope > summary").press("Enter");
      await pane
        .locator("[data-sheet=file]")
        .setInputFiles([file("key.json", portableKey(plan)), file("tasks.jsonl", portableTasks(plan))]);
      await pane.locator("[data-sheet=begin]").press("Enter");
      await focus(get("review"));
      await scope.locator(":scope > summary").press("Enter");
      const decision = scope.locator("[data-decision]");
      const cell = (name: string) => decision.locator("[data-" + name + "]");
      const fold = (name: string) => cell(name).locator(":scope > summary").press("Enter");
      await decision.locator(":scope > summary").press("Enter");
      await fold("impact");
      await cell("impact-threshold").selectOption("10");
      await cell("impact-filter").press("Space");
      await cell("impact-pick").press("Enter");
      await focus(cell("decision-preview"));
      await cell("decision-merge").press("Space");
      await cell("decision-apply").press("Enter");
      await cell("decision-undo").press("Enter");
      await focus(cell("impact-pick"));
      await checkAnalysisPanel(decision, "impact-" + locale);
      await fold("impact");
      await fold("consistency");
      await cell("consistency-preview").press("Enter");
      assert.doesNotMatch(await cell("consistency-content").innerText(), sensitive);
      await checkAnalysisPanel(decision, "consistency-" + locale);
      await fold("consistency");
      await decision.locator(":scope > summary").press("Enter");
      await f("lock").press("Enter");
      const intake = scope.locator("[data-intake]");
      await intake.locator(":scope > summary").press("Enter");
      labels.add(await intake.locator(":scope > summary").innerText());
      const el = (n: string) => intake.locator("[data-" + n + "]");
      const q = (n: string) => el("intake-" + n);
      const choose = (mode: string) => q("mode").selectOption(mode);
      const [a, b] = plan.tasks;
      const reply = (task: typeof a) =>
        JSON.stringify({ custom_id: task.id, output: task.expected, status: "complete" });
      const download = async (name: string) => {
        const [d] = await Promise.all([page.waitForEvent("download"), q(name).press("Enter")]);
        return readFile(await d.path(), "utf8");
      };
      assert.equal(await q("mode").inputValue(), "auto");
      const recovery = el("recovery");
      const rc = (key: string) => recovery.locator("[data-recovery-" + key + "]");
      await recovery.locator(":scope > summary").press("Enter");
      assert.equal(await rc("count=unknown").innerText(), "4");
      await rc('locate="A-1"').press("Enter");
      await focus(el('attempt-pick="A-1"'));
      await el('attempt-blocked="A-1"').press("Enter");
      await rc("confirm").press("Space");
      const [batch] = await Promise.all([page.waitForEvent("download"), rc("save").press("Enter")]);
      assert.equal(await readFile(await batch.path(), "utf8"), portableTasks(plan).split("\n")[0]);
      await el("attempt-undo").press("Enter");
      assert.equal(await rc("save").count(), 0);
      await f("allow").press("Space");
      const [frozen] = await Promise.all([page.waitForEvent("download"), f("save").press("Enter")]);
      const token = JSON.parse(await readFile(await frozen.path(), "utf8"));
      await f("allow").press("Space");
      const event = {
        scope: token.scope,
        attempt: "first",
        side: "B",
        line: 2,
        phase: "saved",
        at: token.issued,
        text: b.expected,
      };
      await el("attempt-file").setInputFiles(
        file("late.jsonl", ["local", "copy"].map((source) => JSON.stringify({ ...event, source })).join("\n")),
      );
      await el('attempt-select="B-2"').press("Enter");
      assert.equal(await el('attempt-select="B-2"').count(), 1);
      await checkAnalysisPanel(recovery, "recovery-" + locale);
      if (locale === "zh-CN") {
        await el("attempt-consent").press("Space");
        await el("attempt-save").press("Enter");
        await el("attempt-note=saved").waitFor();
        await el("attempt-undo").press("Enter");
        assert.equal(await el('attempt-select="B-2"').count(), 0);
        await el("attempt-load").press("Enter");
        await el('attempt-select="B-2"').waitFor();
      }
      await el("attempt-undo").press("Enter");
      await rc("erase").press("Space");
      await rc("clear").press("Enter");
      assert.equal(await rc("count=unknown").innerText(), "4");
      await recovery.locator(":scope > summary").press("Enter");
      const stream = el("stream");
      await stream.locator(":scope > summary").press("Enter");
      const model = "hidden_model",
        last = { model, response: a.expected, done: true, done_reason: "stop" };
      await el("stream-file").setInputFiles(
        file("bad.ndjson", JSON.stringify({ ...last, done_reason: "length" })),
      );
      await el("stream-status=truncated").waitFor();
      assert.equal(await el("stream-accept").count(), 0);
      await el("stream-file").setInputFiles(file("good.ndjson", JSON.stringify(last)));
      await el("stream-slot").selectOption("A1");
      await el("native-stats").locator(":scope > summary").press("Enter");
      const clock = el("clock");
      await clock.locator(":scope > summary").press("Enter");
      const timing = {
        format: "studio.client-clock.v1",
        unit: "ms",
        request: "HiddenRun",
        clock: "privateClock",
        digest: createHash("sha256").update(JSON.stringify(last)).digest("hex"),
        started: 100,
        sent: 102,
        firstByte: 150,
        ended: 300,
        frames: [{ seq: 1, at: 250 }],
        cache: "fresh",
      };
      const pickClock = (meta: unknown) =>
        el("clock-file").setInputFiles(file("renamed.json", JSON.stringify(meta)));
      await pickClock({ ...timing, digest: "a".repeat(64) });
      await el("clock-error=digest").waitFor();
      await focus(el("clock-feedback"));
      await pickClock(timing);
      await el("clock-confirm").waitFor();
      assert.equal(await el('clock-metric="3"').innerText(), "150 ms");
      assert.equal(await el('clock-metric="5"').innerText(), "200 ms");
      await checkAnalysisPanel(clock, "clock-" + locale);
      await el("clock-confirm").press("Space");
      await el("clock-add").press("Enter");
      await el("clock-added").waitFor();
      await focus(el("clock-feedback"));
      assert.equal(await f("left").innerText(), "4");
      await pickClock(timing);
      await el("clock-problem=duplicate").waitFor();
      await el("clock-remove").press("Enter");
      assert.equal(await el("wait-range=A").innerText(), "1–2 / 2");
      await el("wait-first").selectOption("100");
      assert.equal(await el("wait-range=A").innerText(), "0–1 / 2");
      await el("wait-first").selectOption("500");
      await el("wait-end").selectOption("100");
      assert.equal(await el("wait-range=A").innerText(), "0–1 / 2");
      await el("wait-end").selectOption("1000");
      await el("wait-row=A1").locator(":scope > summary").press("Enter");
      await el("wait-exclude").locator(":scope > summary").press("Enter");
      await el("wait-share").locator(":scope > summary").press("Enter");
      const [timingCounts] = await Promise.all([page.waitForEvent("download"), el("wait-save").press("Enter")]);
      const countsRaw = await readFile(await timingCounts.path(), "utf8");
      assert.doesNotMatch(countsRaw, sensitive);
      assert.doesNotMatch(countsRaw, /privateClock|digest|firstByte|started/);
      assert.equal(JSON.parse(countsRaw).A.upper, 2);
      await checkAnalysisPanel(el("wait"), "wait-" + locale);
      await el("wait-share").locator(":scope > summary").press("Enter");
      await el("stream-confirm").press("Space");
      await el("stream-summary").locator(":scope > summary").press("Enter");
      assert.doesNotMatch(await el("stream-summary").innerText(), sensitive);
      await checkAnalysisPanel(stream, "stream-" + locale);
      await el("stream-accept").press("Enter");
      assert.equal(await f("left").innerText(), "3");
      await el("wait-check").press("Space");
      await el("wait-clear").press("Enter");
      await focus(el("wait-count"));
      assert.equal(await el("wait-range=A").count(), 0);
      assert.equal(await f("left").innerText(), "3");
      await decision.locator(":scope > summary").press("Enter");
      await fold("baseline");
      await cell("baseline-preview").press("Enter");
      const snapshot = await cell("baseline-raw").innerText();
      assert.doesNotMatch(snapshot, sensitive);
      await cell("baseline-file").setInputFiles(file("baseline.json", snapshot));
      await cell("baseline-line").first().waitFor();
      assert.ok(await cell("baseline-pick").isDisabled());
      await checkAnalysisPanel(decision, "baseline-" + locale);
      await cell("baseline-undo").press("Enter");
      await decision.locator(":scope > summary").press("Enter");
      await pane.locator("[data-queue-undo]").press("Enter");
      assert.equal(await f("left").innerText(), "4");
      await el("stream-file").setInputFiles(file("bad.ndjson", JSON.stringify(last)));
      await el("stream-slot").waitFor();
      await el("stream-clear").press("Enter");
      assert.equal(await el("stream-slot").count(), 0);
      await stream.locator(":scope > summary").press("Enter");
      const requests = file("HiddenQuestion.jsonl", portableTasks(plan));
      const answers = file("HiddenAnswer.jsonl", reply(b) + "\n{bad\n" + reply(a));
      await el("detect-file").setInputFiles([answers, requests]);
      await el("detect-choice=pair").waitFor();
      assert.equal(await q("selected").count(), 0);
      await checkAnalysisPanel(intake, "sources-" + locale);
      await el("detect-choice=pair").press("Enter");
      await q("selected").waitFor();
      assert.match(await q("selected").innerText(), /2 \/ 2/);
      if (locale === "zh-CN") {
        const files = el("recovery-files");
        await files.locator(":scope > summary").press("Enter");
        await el("recovery-preview").press("Enter");
        const manifest = await el("recovery-content").innerText();
        assert.doesNotMatch(manifest, sensitive);
        await el("recovery-ticket").setInputFiles(file("restore.json", manifest));
        await el("recovery-part=missing").first().waitFor();
        await el("recovery-candidates").setInputFiles([requests]);
        await el("recovery-part=ready").waitFor();
        assert.equal(await el("recovery-part=missing").count(), 1);
        await checkAnalysisPanel(files, "files-" + locale);
        await el("recovery-undo").press("Enter");
        await focus(el("recovery-add"));
        assert.equal(await el("recovery-part=ready").count(), 0);
        await files.locator(":scope > summary").press("Enter");
      }
      await q("first").press("Enter");
      await focus(el('match-index="1"'));
      await q("filter").press("Space");
      assert.equal(await intake.locator("[data-match-index]:visible").count(), 1);
      assert.match(await q("selected").innerText(), /2 \/ 2/);
      await q("filter").press("Space");
      const saved = await download("save"),
        counts = await download("summary");
      assert.doesNotMatch(saved + counts, sensitive);
      assert.equal(JSON.parse(counts).selected, 2);
      // B moves from the first row to the second when the corrected file is loaded.
      const originalRow = el('match-index="0"');
      assert.equal(await originalRow.locator("bdi").innerText(), b.id);
      await originalRow.focus();
      await q("confirm").press("Space");
      await el('source-replace="1"').press("Enter");
      await el("source-replacement").setInputFiles(file("HiddenAnswer.jsonl", reply(a) + "\n" + reply(b)));
      await el("source-delta").waitFor();
      assert.ok(await q("accept").isDisabled());
      await q("resume").press("Enter");
      const resumedRow = el('match-index="1"');
      await focus(resumedRow);
      assert.equal(await resumedRow.locator("bdi").innerText(), b.id);
      assert.ok(!(await q("confirm").isChecked()));
      assert.equal(await f("left").innerText(), "4");
      await el("resume").locator(":scope > summary").press("Enter");
      await el("resume-preview").press("Enter");
      const [ticket] = await Promise.all([page.waitForEvent("download"), el("resume-save").press("Enter")]);
      const savedTicket = await readFile(await ticket.path(), "utf8");
      assert.doesNotMatch(savedTicket, sensitive);
      await el("resume-file").setInputFiles(file("resume.json", savedTicket));
      await el("resume-status=ready").waitFor();
      await checkAnalysisPanel(el("resume"), "resume-" + locale);
      await el("resume-exit").press("Enter");
      await el("resume").locator(":scope > summary").press("Enter");
      await el('source-remove="2"').press("Enter");
      await el('source-index="2"').waitFor({ state: "detached" });
      assert.match(await q("selected").innerText(), /0 \/ 2/);
      await q("file").setInputFiles([requests, answers]);
      await q("selected").waitFor();
      assert.ok(await q("accept").isDisabled());
      await q("map").setInputFiles(file("map.json", saved));
      await page.waitForFunction(
        () => !!document.querySelector("[data-intake-status]")?.textContent?.includes("2 / 2"),
      );
      await checkAnalysisPanel(intake, "intake-" + locale);
      await q("confirm").press("Space");
      await q("accept").press("Enter");
      assert.equal(await f("left").innerText(), "2");
      await pane.locator("[data-queue-undo]").press("Enter");
      assert.equal(await f("left").innerText(), "4");
      await choose("pair");
      await q("side").selectOption("B");
      const changedAnswer = file(
        "HiddenAnswer.jsonl",
        JSON.stringify({ custom_id: a.id, output: "{}", status: "complete" }) + "\n" + reply(b),
      );
      await q("file").setInputFiles([requests, changedAnswer]);
      await q("selected").waitFor();
      await q("map").setInputFiles(file("map.json", saved));
      await el("transfer").waitFor();
      assert.ok(await el("transfer-apply").isDisabled());
      await el('transfer-select="0"').press("Space");
      await checkAnalysisPanel(el("transfer"), "transfer-" + locale);
      await el("transfer-apply").press("Enter");
      assert.match(await q("selected").innerText(), /1 \/ 2/);
      assert.ok(await q("confirm").isDisabled());
      await el("transfer-undo").press("Enter");
      assert.match(await q("selected").innerText(), /2 \/ 2/);
      assert.ok(await q("accept").isDisabled());
      await q("map").setInputFiles(file("map.json", saved));
      await el('transfer-select="0"').press("Space");
      await el("transfer-apply").press("Enter");
      await q("recheck").press("Space");
      await q("confirm").press("Space");
      await q("accept").press("Enter");
      assert.equal(await f("left").innerText(), "3");
      await pane.locator("[data-queue-undo]").press("Enter");
      assert.equal(await f("left").innerText(), "4");
      if (locale === "zh-CN") {
        // Hold the first chunk until a different task is selected.
        await page.evaluate(() => {
          const read = Blob.prototype.arrayBuffer;
          Blob.prototype.arrayBuffer = async function () {
            Blob.prototype.arrayBuffer = read;
            await new Promise<void>((resolve) =>
              window.addEventListener("release-local-read", () => resolve(), { once: true }),
            );
            return read.call(this);
          };
        });
        await q("file").setInputFiles(file("large.jsonl", reply(a) + " ".repeat(175000)));
        await q("cancel").press("Enter");
        await choose("raw");
        await page.evaluate(() => window.dispatchEvent(new Event("release-local-read")));
        assert.equal(await q("accept").count(), 0);
        await el("partitions").locator(":scope > summary").press("Enter");
        await el("partitions-file").setInputFiles(
          file("batch.jsonl", portableTasks(plan) + "\n" + reply(a) + "\n" + reply(b)),
        );
        await el("partitions-report").waitFor();
        await el("partitions-consent").press("Space");
        assert.ok(await el("partitions-save").isEnabled());
        await checkAnalysisPanel(el("partitions"), "partitions-" + locale);
        await el("partitions").locator(":scope > summary").press("Enter");
        await el("constraints").locator(":scope > summary").press("Enter");
        for (const side of ["A", "B"]) {
          await el("constraints-request=" + side).fill(
            JSON.stringify({ prompt: "Q", model: "m", format: side === "A" ? "json" : { type: "object" } }),
          );
          await el("constraints-reply=" + side).fill(
            JSON.stringify({ status: "complete", output: JSON.stringify({ count: side === "A" ? 1 : 2 }) }),
          );
        }
        await el("constraints-compare").press("Enter");
        await el("constraints-report").waitFor();
        await checkAnalysisPanel(el("constraints"), "constraints-" + locale);
        await el("constraints").locator(":scope > summary").press("Enter");
      }
      // Drop one unwrapped answer. Neither the filename nor a successful
      // preview may choose the task or approve a new run on the user's behalf.
      await choose("plain");
      await q("side").selectOption("A");
      await q("drop").evaluate(
        (node, { text, name }) => {
          const dataTransfer = new DataTransfer();
          dataTransfer.items.add(new File([text], name, { type: "application/json" }));
          for (const type of ["dragover", "drop"]) {
            const event = new DragEvent(type, { dataTransfer, bubbles: true, cancelable: true });
            if (node.dispatchEvent(event)) throw new Error(type + " was not handled");
          }
        },
        { text: a.expected, name: b.id + ".json" },
      );
      await focus(q("status"));
      const target = q('line="0"');
      assert.equal(await target.inputValue(), "");
      assert.deepEqual(
        await target.locator("option").evaluateAll((items) => items.map((n) => n.getAttribute("value"))),
        ["", "1", "2"],
      );
      assert.match(await q("selected").innerText(), /0 \/ 2/);
      assert.ok(await q("confirm").isDisabled());
      await target.selectOption("1");
      assert.match(await q("selected").innerText(), /1 \/ 2/);
      assert.ok(await q("confirm").isEnabled());
      assert.ok(await q("accept").isDisabled());
      assert.equal(await f("left").innerText(), "4");
      await choose("raw");
      await q("side").selectOption("A");
      await q("paste").fill(JSON.stringify({ output: a.expected, status: "complete" }));
      await q("preview").press("Enter");
      await q('line="0"').selectOption("1");
      await q("confirm").press("Space");
      await q("accept").press("Enter");
      assert.equal(await f("left").innerText(), "3");
      await pane.locator('[data-intake-origin="manual"]').waitFor({ state: "attached" });
      if (locale === "zh-CN") {
        await choose("chat");
        await el("chat-file").setInputFiles(
          file(
            "chat.json",
            JSON.stringify({
              messages: [
                { role: "user", content: b.prompt },
                {
                  role: "assistant",
                  content: b.expected,
                  model: "small",
                  request: { messages: [{ role: "user", content: b.prompt }] },
                },
              ],
            }),
          ),
        );
        await el("chat-end").selectOption("2");
        await el("chat-start").selectOption("1");
        await el("chat-line").selectOption("2");
        const share = el("chat-summary");
        await share.locator("..").locator(":scope > summary").press("Enter");
        const localSummary = await share.innerText();
        assert.doesNotMatch(localSummary, sensitive);
        await page.evaluate(() => {
          Object.defineProperty(navigator, "clipboard", {
            configurable: true,
            value: {
              async writeText() {
                throw new DOMException("denied", "NotAllowedError");
              },
            },
          });
        });
        await el("chat-copy").press("Enter");
        await el("chat-share-status=denied").waitFor();
        const [downloaded] = await Promise.all([page.waitForEvent("download"), el("chat-save").press("Enter")]);
        assert.deepEqual(JSON.parse(await readFile(await downloaded.path(), "utf8")), JSON.parse(localSummary));
        await checkAnalysisPanel(intake, "conversation-" + locale);
        await el("chat-confirm").press("Space");
        await el("chat-accept").press("Enter");
        await el("chat-done").waitFor();
        await choose("duration");
        await el("durations").locator(":scope > summary").press("Enter");
        await el("durations-file").setInputFiles(
          file(
            "time.json",
            JSON.stringify({
              model: "HiddenModel",
              done: true,
              prompt_eval_count: 81,
              total_duration: 1500001,
              load_duration: 700000,
              prompt_eval_duration: 600000,
              eval_duration: 400000,
            }),
          ),
        );
        await el("durations-report").waitFor();
        assert.match(await el("durations-total").first().innerText(), /1.500001/);
        await checkAnalysisPanel(intake, "duration-" + locale);
        await choose("assertions");
        await el("assertions").locator(":scope > summary").press("Enter");
        await el("pf-file").setInputFiles(
          file(
            "eval.json",
            JSON.stringify({
              results: {
                version: 3,
                results: [
                  {
                    testIdx: 0,
                    promptIdx: 0,
                    prompt: { raw: a.prompt },
                    success: false,
                    failureReason: 1,
                    gradingResult: {
                      pass: false,
                      componentResults: [
                        { pass: false, assertion: { type: "equals", value: "" } },
                        { pass: true },
                      ],
                    },
                    response: { output: a.expected },
                  },
                  { testIdx: 0, promptIdx: 1, success: false, failureReason: 2, error: "offline" },
                ],
              },
            }),
          ),
        );
        await el("pf-column=A").selectOption("0");
        await el("pf-column=B").selectOption("1");
        await el("pf-confirm").press("Enter");
        await el("pf-total").waitFor();
        await el("pf-denominator").first().waitFor();
        await el('pf-line="1"').selectOption("1");
        await el('pf-rules="1"').locator(":scope > summary").press("Enter");
        await checkAnalysisPanel(intake, "assertions-" + locale);
        await el('pf-pause="1"').press("Enter");
        await el('pf-held="1"').waitFor();
        await el("pf-filter").selectOption("held");
        assert.equal(await intake.locator("[data-pf-row]:visible").count(), 1);
        await el('pf-pause="1"').press("Enter");
        await el("pf-filter").selectOption("all");
        await el('pf-rules="1"').waitFor();
      }
      assert.deepEqual(unexpected, []);
      assert.doesNotMatch(
        await page.evaluate(() => JSON.stringify([localStorage, sessionStorage, location.href])),
        sensitive,
      );
      await context.close();
    });
  }
  assert.equal(labels.size, 5);
});
