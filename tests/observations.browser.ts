import { readFile } from "node:fs/promises";
import { scenarioKey } from "@/features/benchmark/observation-scenario";
import { observationSample } from "./fixtures/observation-sample";
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium, webkit } from "playwright";
import { APP_LOCALES } from "@/lib/i18n";
import { portableKey, portableTasks } from "@/features/benchmark/portable-sheet";
import { publicWaitPlan } from "@/features/benchmark/capture-sample";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";
const base = process.env.BENCHMARK_BROWSER_BASE_URL ?? "http://127.0.0.1:3011";
const file = (raw: string, name = "same.json") => ({
  name,
  mimeType: "application/json",
  buffer: Buffer.from(raw),
});
const name = "qwen3.5:0.8b";
const raw =
  ['{"left":', "5}"].map((response, i) => JSON.stringify({ model: name, response, done: i === 1 })).join("\n") +
  "\n";
const wire =
  [
    { stage: "directory", ms: 1 },
    { stage: "device", ms: 2, resident: "absent", session: "d".repeat(64) },
    { stage: "artifact", ms: 3 },
    { stage: "sent" },
    { stage: "headers" },
    { stage: "chunk", data: Buffer.from(raw).toString("base64") },
    { stage: "end" },
    {
      stage: "verified",
      beforeAge: 4,
      template: "c".repeat(64),
      post: { state: "resident", context: 1024, age: 3, shared: false },
    },
  ]
    .map((v) => JSON.stringify(v))
    .join("\n") + "\n";
test("9.189 · local protocols, recovery, withdrawal, timing and scenarios by keyboard", async (t) => {
  assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/);
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const titles = new Set<string>();
  for (const locale of APP_LOCALES)
    await t.test(locale, { timeout: 135000 }, async (journey) => {
      const page = await browser.newPage({
        locale,
        viewport: { width: 320, height: 920 },
        colorScheme: ["ko", "ja"].includes(locale) ? "dark" : "light",
        reducedMotion: "reduce",
        serviceWorkers: "block",
      });
      journey.after(() => page.close());
      page.setDefaultTimeout(18000);
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("websocket", () => errors.push("socket"));
      await page.addInitScript((l) => localStorage.setItem("agent-ui-locale", l), locale);
      let calls = 0,
        devices = 0;
      const scans: string[] = [];
      await page.route("**/*", async (route) => {
        const req = route.request(),
          url = new URL(req.url());
        if (url.origin === base && url.pathname === "/api/benchmarks/capture" && req.method() === "POST") {
          const h = req.headers(),
            op = h["x-device-action"];
          if (op === "catalog") {
            const id = randomUUID();
            scans.push(id);
            return route.fulfill({
              json: {
                options: [
                  {
                    id,
                    label: name,
                    digest: "a".repeat(64),
                    version: "0.31.1",
                    quantization: "Q8_0",
                    bytes: 1300000000,
                  },
                ],
                excluded: 0,
                ttlMs: 120000,
              },
            });
          }
          if (op === "stop") return route.fulfill({ json: { requested: true } });
          if (
            op === "run" &&
            h["x-device-ticket"] === scans.at(-1) &&
            h["x-capture-consent"] === "public-one-v1" &&
            !req.postData()
          ) {
            calls++;
            return route.fulfill({ body: wire, contentType: "application/x-ndjson" }).catch(() => {});
          }
        }
        if (
          url.origin === base &&
          url.pathname === "/api/benchmarks/machine" &&
          req.method() === "POST" &&
          req.headers()["x-device-action"] === "resource-snapshot" &&
          !req.postData()
        ) {
          devices++;
          return route.fulfill({
            json: {
              at: Date.now(),
              source: randomUUID(),
              system: "other",
              pressure: null,
              free: null,
              cache: null,
              tasks: null,
              temporary: null,
              models: [],
            },
          });
        }
        if (url.origin === base && req.method() === "GET") {
          if (url.pathname.startsWith("/api/"))
            return route.fulfill({
              json: { targets: [], sessions: [], promptSets: [], regressions: [], variants: {}, destinations: {} },
            });
          return route.continue();
        }
        errors.push(req.method());
        return route.abort();
      });
      await page.goto(base + "/benchmarks/upgrade", { waitUntil: "networkidle" });
      const loc = (k: string) => page.locator("[data-" + k + "]"),
        key = (k: string) => loc(k).press("Enter"),
        open = (k: string) => loc(k).locator(":scope > summary").press("Enter");
      const panel = (k: string) => checkAnalysisPanel(loc(k), locale + "-" + k);

      const pick = async (id: string, ...data: string[]) => {
        const [choice] = await Promise.all([page.waitForEvent("filechooser"), key(id)]);
        await choice.setFiles(data.map((d) => file(d)));
      };
      const focused = async (id: string) => {
        await page.locator("[data-" + id + "]:focus").waitFor();
      };
      const download = async (id: string) => {
        const [d] = await Promise.all([page.waitForEvent("download"), key(id)]);
        return readFile(await d.path(), "utf8");
      };
      const restart = async () => {
        await page.goto(base + "/benchmarks/upgrade", { waitUntil: "networkidle" });
        await open("observe");
        assert.equal(await loc("observe-item").count(), 0);
        assert.equal(await loc("capture-run").count(), 0);
      };
      // Emit only an intercepted, local test event stream. No service or inference.
      await open("capture");
      await key("capture-scan");
      await loc("capture-model").selectOption(name);
      await loc("capture-confirm").press("Space");
      await key("capture-run");
      await loc("capture-result=pass").waitFor();
      await open("observation-save");
      const receipt = await download("observation-download");
      assert.doesNotMatch(receipt, /left|\/Users\//);
      const log = await download("capture-log"),
        clock = await download("capture-timing");
      assert.equal(calls, 1);
      await restart();
      titles.add(await loc("observe").locator(":scope > summary").innerText());
      await open("capture");
      await key("capture-scan");
      await loc("capture-model").selectOption(name);
      await loc("capture-confirm").press("Space");
      await pick("observe-open", log);
      await focused("observe-status=done");
      await loc("observed=missing").waitFor();
      assert.equal(await loc("capture-run").count(), 0);
      await open("observed-answer");
      await loc("observed-manual").press("Space");
      await loc("observed-score=manual").waitFor();
      await open("observed-answer");
      await pick("observe-open", clock + " ", receipt);
      await loc("observed=conflict").waitFor();
      await pick('observe-replace="2"', clock);
      await loc("observed=verified").waitFor();
      await loc("observed-score=receipt").waitFor();
      await key("replay");
      await key("replay-remove");
      await loc("observed=verified").waitFor();
      await panel("observe");
      await key('observe-remove="3"');
      await loc("observed=clock").waitFor();
      assert.equal(await loc("observed-score=receipt").count(), 0);
      assert.equal(await loc("observed-point=ready").innerText(), "—");
      // A second read must win over a late completion. A cancelled replacement must preserve both originals.
      async function late() {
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
        await loc("observe-files").setInputFiles(file(receipt, "late.json"));
      }
      for (const cancel of [true, false]) {
        await late();
        await loc("observe-status=busy").waitFor();
        if (cancel) {
          await key("observe-cancel");
          await focused("observe-status=cancelled");
        } else {
          await pick("observe-open", receipt);
          await loc("observed=verified").waitFor();
        }
        await page.evaluate(() => {
          window.dispatchEvent(new Event("release-local-read"));
        });
        await page.evaluate(
          () =>
            new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
        );
        assert.equal(await loc("observe-item").count(), cancel ? 2 : 3);
      }
      await key("observe-clear");
      await focused("observe-status=cleared");
      await loc("observe-files").evaluate((node, text) => {
        const transfer = new DataTransfer();
        transfer.items.add(new File([text], "same.json"));
        const input = node as HTMLInputElement;
        for (let i = 0; i < 2; i++) {
          input.files = transfer.files;
          input.dispatchEvent(new Event("change", { bubbles: true }));
        }
      }, log);
      await loc("observed=missing").waitFor();
      assert.equal(await loc("observe-item").count(), 1);
      await key("observe-clear");
      await focused("observe-status=cleared");
      assert.equal(await loc("observed").count(), 0);
      const b = { model: "other:1b", artifact: "b".repeat(64) },
        warm = { before: "resident" as const };
      const fixtures = await Promise.all([
        observationSample(1, 2500),
        observationSample(2, 300, b),
        observationSample(3, 200, warm),
        observationSample(4, 2500, { ...warm, ...b }),
        observationSample(5, 2800),
      ]);
      await pick("observe-open", ...fixtures.flatMap((f) => f.files));
      await loc("observed=verified").nth(4).waitFor();
      await open("observe-compare");
      await loc('observe-side="1"').selectOption({ index: 2 });
      assert.equal(await loc("observe-delta").count(), 0);
      await loc('observe-side="1"').selectOption({ index: 4 });
      assert.match(await loc("observe-delta").innerText(), /300 ms/);
      await loc('observe-side="0"').selectOption({ index: 4 });
      assert.notEqual(await loc('observe-side="0"').inputValue(), await loc('observe-side="1"').inputValue());
      await panel("observe-compare");
      await open("scenario");
      await loc("scenario-side=A").selectOption({ index: 1 });
      await loc("scenario-side=B").selectOption({ index: 2 });
      await loc("scenario-share").fill("65");
      await loc("scenario-end").fill("1000");
      await loc("scenario-reversal").waitFor();
      await loc("scenario-speed").waitFor();
      await key("scenario-prefs=save");
      // Verify persistence independently from the next page's controlled inputs.
      const preference = () => page.evaluate((id) => localStorage.getItem(id), scenarioKey);
      await loc("scenario").locator(':scope > [role="status"]:not(:empty)').waitFor();
      assert.equal(await preference(), "[65,1000,null]");
      await open("scenario-preview");
      assert.doesNotMatch(await download("scenario-download"), /left|test:1b|other:1b|clock-|req-|[a-f0-9]{64}/);
      await panel("scenario");
      await key("observe-clear");
      await pick("observe-open", ...fixtures.flatMap((f) => f.files));
      await loc("observed=verified").nth(4).waitFor();
      assert.equal(await loc("scenario-side=A").inputValue(), "0");
      await late();
      await loc("observe-status=busy").waitFor();
      await restart();
      await open("scenario");
      assert.equal(await preference(), "[65,1000,null]");
      assert.equal(await loc("scenario-share").inputValue(), "50");
      await key("scenario-prefs=restore");
      await loc("scenario").locator(':scope > [role="status"]:not(:empty)').waitFor();
      assert.equal(await loc("scenario-share").inputValue(), "65");
      assert.equal(await loc("scenario-end").inputValue(), "1000");
      await key("scenario-prefs=clear");
      assert.equal(await preference(), null);
      assert.equal(devices, 0);
      await open("machine");
      await key("machine-refresh");
      await loc("machine-sensor").first().waitFor();
      assert.equal(devices, 1);
      await open("observe-load");
      const phases = [
        ["message.delta", 10, "A"],
        ["prompt_processing.start", 20, "B"],
        ["prompt_processing.end", 60, "B"],
        ["message.delta", 90, "A"],
      ]
        .map(([type, atMs, requestId]) =>
          JSON.stringify({
            type,
            atMs,
            clock: "ui",
            instanceId: "m",
            requestId,
            ...(type === "message.delta" ? { content: "privateOnly" } : {}),
          }),
        )
        .join("\n");
      await pick("load-open=lm", phases);
      await loc("load-gap=overlap").waitFor();
      await key("load-exclude");
      assert.equal(await loc("load-gap=overlap").count(), 0);
      await key("load-exclude");
      await checkAnalysisPanel(loc("observe-load"), locale + "-lm-overlap");
      await loc("load-mode").selectOption("vllm");
      const run = JSON.stringify({
        command: "vllm bench serve --num-warmups 1 --seed 42 --host privateOnly",
        ttfts: [0.2, null, 0.4],
        errors: ["", "timeout", ""],
        warmup_isolation: "isolated",
        cached_tokens: [0, null, 2],
      });
      for (const side of ["a", "b"]) {
        await pick("load-open=" + side, run);
        await loc("load-role=" + side).selectOption("regular");
      }
      await loc("load-seed").waitFor();
      assert.doesNotMatch(await loc("observe-load").innerText(), /privateOnly/);
      await panel("observe-load");
      await key("load-clear");
      const plan = publicWaitPlan(),
        task = plan.tasks[0];
      await open("extraction");
      await open("portable-sheet");
      await loc("sheet=file").setInputFiles([
        file(portableKey(plan), "key.json"),
        file(portableTasks(plan), "tasks.jsonl"),
      ]);
      await key("sheet=begin");
      await open("scope");
      await key("scope-lock");
      await open("intake");
      await open("repeat");
      const repeated = [0, 1].map((i) => ({
        id: "r" + i,
        testIdx: 0,
        promptIdx: 0,
        repeatIndex: i,
        vars: { custom_id: task.id },
        prompt: { raw: task.prompt },
        provider: { id: "local", config: { temperature: 0 } },
        response: { output: task.expected, cached: false },
        latencyMs: 100,
        success: true,
      }));
      await pick("repeat-open", JSON.stringify({ evalId: "ev", results: { version: 3, results: repeated } }));
      assert.equal(await loc("repeat-count=fresh").innerText(), "2");
      await key("repeat-toggle");
      assert.match(await loc("repeat-ms").innerText(), /200 ms/);
      await panel("repeat");
      await key("repeat-clear");
      assert.equal(calls, 1);
      assert.equal(devices, 1);
      assert.deepEqual(errors, []);
    });
  assert.equal(titles.size, APP_LOCALES.length);
});
