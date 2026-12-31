import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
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
const meta = JSON.stringify({
  format: "studio.client-clock.v1",
  unit: "ms",
  digest: createHash("sha256").update(raw).digest("hex"),
  request: "hidden",
  clock: "private",
  started: 0,
  sent: 1,
  ended: 4000,
  frames: [
    { seq: 1, at: 20 },
    { seq: 2, at: 3000 },
  ],
});
const wire =
  [
    { stage: "directory", ms: 1 },
    { stage: "device", ms: 2, resident: "absent" },
    { stage: "artifact", ms: 3 },
    { stage: "sent" },
    { stage: "headers" },
    { stage: "chunk", data: Buffer.from(raw).toString("base64") },
    { stage: "end" },
    { stage: "verified" },
  ]
    .map((v) => JSON.stringify(v))
    .join("\n") + "\n";
test("9.179 · local fixture only · replay, interrupt, recover, pair, undo, inspect and restore", async (t) => {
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
        release = () => {};
      const hold = new Promise<void>((r) => (release = r));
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
            if (++calls === 1) await hold;
            return route.fulfill({ body: wire, contentType: "application/x-ndjson" }).catch(() => {});
          }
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
      await key("replay");
      await loc("replay-report").waitFor();
      titles.add(await loc("replay").innerText());
      await loc("wait-end").selectOption("1000");
      assert.match(await loc("wait-range=A").innerText(), /0 \/ 1/);
      assert.match(await loc("wait-range=B").innerText(), /1 \/ 1/);
      await key("limits=save");
      await key("replay-remove");
      await key("replay");
      await key("limits=restore");
      assert.equal(await loc("wait-end").inputValue(), "1000");
      await key("replay-remove");
      assert.equal(calls, 0);
      await open("capture");
      async function request() {
        await key("capture-scan");
        await loc("capture-model").selectOption(name);
        assert.ok(await loc("capture-run").isDisabled());
        await loc("capture-confirm").press("Space");
        await key("capture-run");
      }
      const inFlight = page.waitForRequest((r) => r.headers()["x-device-action"] === "run");
      await request();
      await inFlight;
      await key("capture-cancel");
      release();
      await loc("capture-result=cancelled").waitFor();
      await request();
      await loc("capture-result=pass").waitFor();
      await loc("capture-recovered").waitFor();
      await panel("capture-desk");
      await key("capture-undo");
      await loc("capture-result=cancelled").waitFor();
      await key("capture-undo");
      assert.equal(calls, 2);
      await open("capture");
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
      await open("stream");
      await open("pairs");
      const [files] = await Promise.all([page.waitForEvent("filechooser"), key("pairs-open")]);
      await files.setFiles([file(meta), file(raw)]);
      const slot = loc("pairs-slot");
      await slot.waitFor();
      assert.equal(await slot.inputValue(), "");
      await slot.selectOption("A1");
      await loc("pairs-confirm").press("Space");
      await panel("pairs");
      await key("pairs-apply");
      await loc("pairs-decision=duplicate").waitFor();
      await key("limits=restore");
      assert.equal(await loc("wait-end").inputValue(), "1000");
      await loc('stalled="1"').waitFor();
      await open("pause-export");
      assert.doesNotMatch(await loc("pause-export").innerText(), /hidden|private|qwen|left/);
      await open("wait-row=A1");
      await open('wait-run="0"');
      await open("pauses");
      await open("reveal");
      const logFile = loc("reveal").locator("input");
      await logFile.setInputFiles(file(raw + " "));
      await loc("reveal").getByRole("alert").waitFor();
      await logFile.setInputFiles(file(raw));
      await loc("reveal").locator("pre").waitFor();
      await open("pauses");
      await loc("reveal").locator("pre").waitFor({ state: "detached" });
      await key("pairs-undo");
      assert.ok(!(await loc("pairs-confirm").isChecked()));
      await page.evaluate(() => {
        const read = Blob.prototype.arrayBuffer;
        Blob.prototype.arrayBuffer = async function () {
          if (this instanceof File && this.name === "delayed") {
            await new Promise<void>((resolve) => {
              Object.assign(window, { releaseRead: resolve });
            });
          }
          return read.call(this);
        };
      });
      await loc("pairs-replace").first().setInputFiles(file("{}", "delayed"));
      await key("pairs-stop");
      await page.evaluate(() => Reflect.get(window, "releaseRead")());
      await loc("pairs-replace").first().setInputFiles(file("{}"));
      await loc("pairs-item=missing").waitFor();
      await loc("pairs-replace").first().setInputFiles(file(meta));
      await slot.waitFor();
      assert.equal(await slot.inputValue(), "");
      await loc("pairs-files").setInputFiles({
        name: "oversize",
        mimeType: "application/json",
        buffer: Buffer.alloc(1048577),
      });
      await loc("pairs-status").getByRole("alert").waitFor();
      assert.equal(await slot.count(), 1);
      await key("pairs-clear");
      await open("stream");
      await open("service-logs");
      await loc("service-format").selectOption("vllm");
      await loc("service-round").selectOption("regular");
      await loc("service-file").setInputFiles(
        file(
          JSON.stringify({
            ttfts: [0.1, 0.2],
            queue_times: [0.02, null],
            server_queue_times: [null, 0.01],
            errors: ["", ""],
          }),
        ),
      );
      await open("service-details");
      await loc("service-format").selectOption("lms");
      const log = [
        { timestamp: 1, data: { type: "llm.prediction.input", modelIdentifier: "demo", input: "secret" } },
        ...["client-disconnected", "server-finished"].map((event) => ({
          format: "fls.lms.v1",
          event,
          instanceId: "i",
          requestId: "a",
        })),
      ];
      await loc("service-file").setInputFiles(file(log.map((v) => JSON.stringify(v)).join("\n")));
      await loc("service-run=lms").waitFor();
      assert.doesNotMatch(await loc("service-logs").innerText(), /secret/);
      await panel("service-logs");
      await open("service-logs");
      await open("snapshot");
      for (const slot of ["before", "after"]) {
        const after = slot === "after";
        const row = {
          id: slot + "1",
          testIdx: 0,
          promptIdx: 0,
          vars: { custom_id: task.id },
          prompt: { raw: task.prompt },
          provider: { id: "local", config: { temperature: 0 } },
          response: { output: after ? task.expected : "{}", cached: false },
          latencyMs: after ? 150 : 100,
          success: after,
        };
        const [picker] = await Promise.all([page.waitForEvent("filechooser"), key("snapshot-choose=" + slot)]);
        await picker.setFiles(file(JSON.stringify({ evalId: slot, results: { version: 3, results: [row] } })));
      }
      await key("snapshot-merge");
      await loc("snapshot-current=merged").waitFor();
      assert.match(await loc("snapshot-delta").innerText(), /50/);
      await panel("snapshot");
      await key("snapshot-undo");
      await loc("snapshot-current=restored").waitFor();
      assert.equal(calls, 2);
      assert.deepEqual(errors, []);
    });
  assert.equal(titles.size, APP_LOCALES.length);
});
