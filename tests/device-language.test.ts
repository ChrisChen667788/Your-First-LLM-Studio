import assert from "node:assert/strict";
import { once } from "node:events";
import { createHash, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { compareDevices } from "../features/benchmark/device-comparison";
import { parseDeviceReceipt, portableRecipe as browserRecipe } from "../features/benchmark/device-receipt";
import { publicTasks } from "../features/benchmark/device-tasks";
import { readDetails } from "../features/benchmark/DeviceTimeline";
import { check, options, portableRecipe } from "../scripts/local-device-check.mjs";

const asFile = (value: unknown) => new File([JSON.stringify(value)], "receipt.json");
const sha = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

test("all nine language and workload pairs replay exactly, retaining the original Chinese v1 hashes", t => {
  const directory = mkdtempSync(join(tmpdir(), "device-recipe-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const name = join(directory, "saved.json");
  const historical = {
    short: "d2117e71ac9d954b2aa284f01e6cf9727fe06176aaa15521720f5e7895560271",
    mixed: "a7ace11a86592dea420f0be3df8d0e83f4c8baca40c37a31ec6e88b784499bf3",
    control: "f0d79b0c9aff1f3034a2c27a5665d7930bfc2e02e748953b139b31f08c1d882c",
  };
  const hashes = new Set();
  for (const language of ["zh", "en", "ja"]) {
    for (const workload of ["short", "mixed", "control"] as const) {
      const args = ["--model", "fixture", "--requests", "120", "--workload", workload];
      const { recipe } = options([...args, "--language", language])!;
      if (language === "zh") {
        assert.deepEqual(recipe, options(args)!.recipe);
        assert.equal(recipe.tasksSha256, historical[workload]);
        assert.equal("inputLanguage" in recipe, false);
      } else assert.equal(recipe.inputLanguage, language);
      const portable = portableRecipe({ recipe, runId: randomUUID() });
      hashes.add(recipe.tasksSha256);
      assert.deepEqual(portable.tasks, publicTasks(recipe));
      assert.equal(sha(portable.tasks), recipe.tasksSha256);
      writeFileSync(name, JSON.stringify(portable, null, 2));
      const replay = ["--model", "other", "--recipe", name];
      assert.deepEqual(options(replay)!.recipe, recipe);
      assert.throws(() => options([...replay, "--language", "en"]), /override/);
      portable.tasks[0].prompt += "!";
      writeFileSync(name, JSON.stringify(portable));
      assert.throws(() => options(replay));
    }
  }
  assert.equal(hashes.size, 9);
  assert.throws(() => options(["--model", "fixture", "--language", "fr"]), /language/);
});

test("multilingual loopback counts strict numeric answers, verifies private logs and prevents cross-language device comparisons", async t => {
  const model = "fixture-private-model";
  const prompts: string[] = [];
  const server = createServer(async (request, response) => {
    if (request.method === "GET") {
      const result = request.url === "/api/version" ? { version: "0.31.1" } : request.url === "/api/ps" ?
        { models: [] } : { models: [{ name: model, digest: "a".repeat(64), details: { quantization_level: "Q4_K_M" } }] };
      response.end(JSON.stringify(result));
      return;
    }
    assert.equal(request.url, "/api/chat");
    let body = "";
    for await (const chunk of request) body += chunk;
    const prompt: string = JSON.parse(body).messages[0].content;
    prompts.push(prompt);
    const amount = prompt.match(/(?:amount paid \$|支払額は)(\d+)/)?.[1];
    assert.ok(amount);
    // The service echoes a string for longer tasks. Only numeric amounts should pass.
    const content = JSON.stringify({ amount: /Voided\.|取り消し済み/.test(prompt) ? amount : Number(amount) });
    response.setHeader("content-type", "application/x-ndjson");
    response.end(JSON.stringify({ model, message: { content }, done: true, done_reason: "stop",
      prompt_eval_count: 27, eval_count: 6 }) + "\n");
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.closeAllConnections(); server.close(); });
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const run = async (language: "ja" | "en") => {
    prompts.length = 0;
    const cfg = options(["--base", "http://127.0.0.1:" + address.port, "--model", model,
      "--language", language, "--workload", "mixed", "--levels", "1,2", "--requests", "4",
      "--min-goodput", "1", "--max-miss-pct", "50",
      "--local-execution", "--verify-artifact"])!;
    const { summary, details } = await check(cfg, new AbortController().signal, () => ({ sensor: "available-ratio", level: "normal" }));
    const parsed = await parseDeviceReceipt(asFile(summary));
    assert.equal(parsed.stopped, null);
    assert.equal(parsed.artifact?.status, "catalog-match");
    assert.equal(parsed.recipe.inputLanguage, language);
    assert.deepEqual(browserRecipe(parsed), portableRecipe(summary));
    const tasks = publicTasks(parsed.recipe);
    assert.deepEqual(prompts.slice(0, 5), tasks.map(task => task.prompt));
    assert.equal(prompts.length, 9);
    assert.match(prompts[0], language === "ja" ? /支払額は103円/ : /amount paid \$103/);
    for (const stage of parsed.stages) assert.deepEqual(stage.correctTimelyByLength, { short: 2, long: 0 });
    assert.doesNotMatch(JSON.stringify([summary, details]), /fixture-private-model|127\.0\.0\.1|支払額|amount paid/);
    assert.equal((await readDetails(asFile(details), parsed)).length, 2);
    const wrong = language === "en" ? "ja" : "en";
    for (const change of [{ inputLanguage: wrong }, { modelHash: "0".repeat(64) }, { tasksSha256: "0".repeat(64) }])
      await assert.rejects(readDetails(asFile({ ...details, ...change }), parsed));
    details.stages[0].rows[0].inputBytes!++;
    await assert.rejects(readDetails(asFile(details), parsed));
    const recipe = { ...parsed.recipe, inputLanguage: wrong };
    await assert.rejects(parseDeviceReceipt(asFile({ ...parsed, warmup: { ...parsed.warmup, inputBytes: 1 } })));
    await assert.rejects(parseDeviceReceipt(asFile({ ...parsed, recipe, recipeSha256: sha(recipe) })));
    recipe.id = wrong + "-receipt-amount-mixed.v1";
    await assert.rejects(parseDeviceReceipt(asFile({ ...parsed, recipe, recipeSha256: sha(recipe) })));
    delete summary.stages[0].correctTimelyByLength;
    await assert.rejects(parseDeviceReceipt(asFile(summary)));
    return parsed;
  };
  const ja = await run("ja");
  const en = await run("en");
  const result = compareDevices(ja, en, "same");
  assert.equal(result.comparable, false);
  assert.match(result.blocked.join(), /输入语言/);
  assert.deepEqual(result.rows, []);
  assert.equal(compareDevices(ja, await run("ja"), "same").comparable, true);
});

test("new Chinese private files identify the language and old Chinese logs remain readable", async () => {
  const cfg = options(["--model", "fixture"])!;
  const { summary, details } = await check(cfg, AbortSignal.abort(), () => null);
  const receipt = await parseDeviceReceipt(asFile(summary));
  assert.equal(details.inputLanguage, "zh");
  const { runId, recipeSha256, stages } = details;
  const legacy = { runId, recipeSha256, stages };
  assert.deepEqual(await readDetails(asFile(legacy), receipt), []);
  assert.deepEqual(await readDetails(asFile(details), receipt), []);
  await assert.rejects(readDetails(asFile({ ...legacy, inputLanguage: "ja" }), receipt));
});
