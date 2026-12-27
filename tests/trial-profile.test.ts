import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { deviceLauncher } from "@/features/benchmark/device-launch";
import { checkTrialTarget, localTrialCatalog, type TrialRead } from "@/features/benchmark/trial-catalog";
import {
  choiceLifetime,
  readTrialList,
  ticketLifetime,
  trialJob,
  trialMatches,
} from "@/features/benchmark/trial-profile";
import { parseDeviceReceipt } from "@/features/benchmark/device-receipt";
import { modelRow, selection, testRead, trialRequest } from "./fixtures/trial-api";
import { check } from "../scripts/local-device-check.mjs";

const signal = () => new AbortController().signal;
const clean = () => ({ level: "normal" as const, sensor: "darwin-vm" as const });
test("local inventory excludes cloud, malformed, same-name and incomplete rows", async () => {
  const item = modelRow("chat:small");
  const cloud = modelRow("chat:cloud");
  const rows = [
    modelRow(),
    { ...item, name: item.name.toUpperCase(), model: item.name.toUpperCase() },
    item,
    cloud,
    { ...modelRow("proxy:one"), remote_model: "local-looking" },
    { ...modelRow("symlink:one"), model: "other" },
    { ...modelRow("weak:one"), digest: "abc" },
    modelRow("../private:tag"),
    modelRow("bad\npath:tag"),
    { ...modelRow("foo:a"), size: 0 },
  ];
  const result = await localTrialCatalog(signal(), (p, s) =>
    p === "/api/tags" ? Promise.resolve({ models: rows }) : testRead(p, s),
  );
  assert.equal(result.excluded, rows.length - 1);
  assert.equal(result.targets[0].name, "qwen3.5:0.8b");
  for (const changed of [
    { name: "other:tag" },
    { model: "other:tag" },
    { error: "incomplete response" },
    { remote_host: "remote" },
    { capabilities: ["embedding"] },
    { details: { ...item.details, quantization_level: "Q6" } },
  ]) {
    assert.notEqual(
      await checkTrialTarget(result.targets[0], signal(), async (p, s, m) =>
        p === "/api/show" ? { ...((await testRead(p, s, m)) as object), ...changed } : testRead(p, s, m),
      ),
      "ready",
    );
  }
  await assert.rejects(localTrialCatalog(signal(), async () => ({ models: Array(513).fill(item) })));
  for (const endpoint of ["/api/tags", "/api/version"]) {
    await assert.rejects(
      localTrialCatalog(signal(), async (p, s) => {
        const data = await testRead(p, s);
        return p === endpoint ? { ...(data as object), error: "stale" } : data;
      }),
    );
  }
});
test("only a minimal verified list can be rendered", () => {
  const row = { id: randomUUID(), bytes: 11, label: "a:4b", quantization: "Q4", secret: "private" };
  const list = { options: [row], excluded: 0, ttlMs: choiceLifetime };
  assert.ok(!JSON.stringify(readTrialList(list)).includes("private"));
  assert.throws(() => readTrialList({ ...list, options: [row, row] }));
  assert.throws(() => readTrialList({ ...list, options: [row, { ...row, id: randomUUID(), label: "A:4B" }] }));
  assert.throws(() => readTrialList({ ...list, options: [{ ...row, label: "../bad:tag" }] }));
});
test("load profiles bind the tested device, locale, duration and artifact; no generation during discovery", async (t) => {
  const previous = { ...process.env };
  t.after(() => {
    for (const k of ["FIRST_LLM_OPERATOR_TOKEN", "FIRST_LLM_WEB_HOST", "FIRST_LLM_DEVICE_CHECK"]) {
      if (previous[k] === undefined) delete process.env[k];
      else process.env[k] = previous[k];
    }
  });
  delete process.env.FIRST_LLM_OPERATOR_TOKEN;
  process.env.FIRST_LLM_WEB_HOST = "127.0.0.1";
  process.env.FIRST_LLM_DEVICE_CHECK = "1";
  let now = 1,
    count = 0,
    changed = false;
  const inventory: TrialRead = async (p, s, m) =>
    p === "/api/version" && changed ? { version: "9.9.9" } : testRead(p, s, m);
  const handler = deviceLauncher(
    async (cfg) => {
      count++;
      assert.equal(cfg.recipe.timeoutMs, 60000);
      assert.equal(cfg.recipe.maxSeconds, 100);
      assert.equal(cfg.recipe.inputLanguage, "ja");
      assert.equal(cfg.expectedArtifact?.digest, "a".repeat(64));
      assert.equal(cfg.recipe.pressureLimit, "warning");
      return check(cfg, AbortSignal.abort(), clean);
    },
    clean,
    inventory,
    () => now,
  );
  const send = (action: string, id = "", h: Record<string, string> = {}) => handler(trialRequest(action, id, h));
  const list = async () => {
    const res = await send("catalog");
    const data = await res.json();
    assert.doesNotMatch(JSON.stringify(data), /aaaaaaaa|digest|modelfile/);
    return readTrialList(data).options[0].id;
  };
  const prep = async (id: string) => send("prepare", "", selection(id, "ja", "extended"));
  assert.equal((await prep("qwen3.5:0.8b")).status, 400);
  const expiring = await list();
  now += choiceLifetime;
  assert.equal((await prep(expiring)).status, 409);
  const a = await list();
  assert.equal((await send("prepare", "", selection(a, "zz", "short"))).status, 400);
  assert.equal((await send("prepare", "", selection(a, "zh", "custom"))).status, 400);
  assert.equal((await handler(trialRequest("catalog", "", {}, "user prompt"))).status, 403);
  const stale = await (await prep(a)).json();
  assert.equal((await prep(a)).status, 409);
  now += ticketLifetime;
  assert.equal((await send("start", stale.ticket)).status, 409);
  const first = await (await prep(await list())).json();
  changed = true;
  assert.equal((await send("start", first.ticket)).status, 422);
  changed = false;
  assert.equal((await send("start", first.ticket)).status, 409);
  const revoked = await (await prep(await list())).json();
  await send("stop", revoked.ticket);
  assert.equal((await send("start", revoked.ticket)).status, 409);
  assert.equal(count, 0);
  const current = await (await prep(await list())).json();
  const res = await send("start", current.ticket);
  const receipt = await parseDeviceReceipt(new File([await res.blob()], "r.json"));
  assert.equal(count, 1);
  assert.equal(await trialMatches(receipt, "qwen3.5:0.8b", "ja", "extended"), true);
  assert.equal(await trialMatches(receipt, "other:tag", "ja", "extended"), false);
  assert.equal(await trialMatches(receipt, "qwen3.5:0.8b", "en", "extended"), false);
  assert.equal(await trialMatches(receipt, "qwen3.5:0.8b", "ja", "short"), false);
  const expected = { version: "0.30.1", quantization: "Q8_0", digest: "a".repeat(64) };
  const matched = { ...receipt, artifact: { status: "catalog-match" as const, ...expected } };
  const label = "qwen3.5:0.8b";
  assert.ok(await trialMatches(matched, label, "ja", "extended", expected));
  assert.ok(
    await trialMatches(matched, label, "ja", "extended", {
      version: expected.version,
      quantization: expected.quantization,
    }),
  );
  for (const change of [{ digest: "b".repeat(64) }, { version: "9.0.1" }, { quantization: "F32" }])
    assert.equal(await trialMatches(matched, label, "ja", "extended", { ...expected, ...change }), false);
  assert.equal(await trialMatches({ ...receipt, stopped: null }, label, "ja", "extended", expected), false);
  assert.equal(
    await trialMatches({ ...receipt, artifact: { status: "changed" } }, label, "ja", "extended", expected),
    false,
  );
});

test("refreshing an existing review never attaches its revoked ticket to discovery", () => {
  const id = randomUUID();
  assert.equal(trialJob("catalog", id).ticket, undefined);
  assert.equal(trialJob("prepare", id).ticket, undefined);
  assert.equal(trialJob("start", id).ticket, id);
});

test("late inventory, stop during capability checks and a conflicting postflight all fail closed", async (t) => {
  for (const [key, value] of Object.entries({
    FIRST_LLM_WEB_HOST: "127.0.0.1",
    FIRST_LLM_DEVICE_CHECK: "1",
    FIRST_LLM_OPERATOR_TOKEN: "",
  })) {
    const before = process.env[key];
    t.after(() => {
      if (before === undefined) delete process.env[key];
      else process.env[key] = before;
    });
    if (value) process.env[key] = value;
    else delete process.env[key];
  }
  function deferred() {
    let release!: () => void;
    const ready = new Promise<void>((r) => {
      release = r;
    });
    return { ready, release };
  }
  const blockCatalog = deferred(),
    entered = deferred(),
    waiting = deferred();
  let hold = false,
    pauseShow = false,
    calls = 0;
  const read: TrialRead = async (path, s, model) => {
    if (path === "/api/tags" && hold) {
      hold = false;
      entered.release();
      await blockCatalog.ready;
    }
    if (path === "/api/show" && pauseShow) {
      waiting.release();
      await new Promise<never>((_, reject) => s.addEventListener("abort", () => reject(s.reason), { once: true }));
    }
    return testRead(path, s, model);
  };
  const h = deviceLauncher(
    async (cfg) => {
      calls++;
      const result = await check(cfg, AbortSignal.abort(), clean);
      result.summary.artifact = {
        status: "catalog-match",
        version: "0.30.1",
        quantization: "Q8_0",
        digest: "b".repeat(64),
      };
      return result;
    },
    clean,
    read,
  );
  const send = (action: string, id = "", headers: Record<string, string> = {}) => h(trialRequest(action, id, headers));
  async function prepare() {
    const result = readTrialList(await (await send("catalog")).json());
    const reply = await send("prepare", "", selection(result.options[0].id));
    assert.equal(reply.status, 200);
    return (await reply.json()).ticket as string;
  }
  const ticket = await prepare();
  hold = true;
  const lateCatalog = send("catalog");
  await entered.ready;
  pauseShow = true;
  const start = send("start", ticket);
  await waiting.ready;
  blockCatalog.release();
  assert.equal((await lateCatalog).status, 409);
  await send("stop", ticket);
  const cancelled = await start;
  assert.equal(cancelled.status, 409);
  assert.equal((await cancelled.json()).reason, "cancelled");
  assert.equal(calls, 0);
  pauseShow = false;
  const wrong = await send("start", await prepare());
  assert.equal(wrong.status, 422);
  assert.deepEqual(await wrong.json(), { reason: "invalid" });
  assert.equal(calls, 1);
});

test("5.4.2 catalog deadlines and expired tickets stay distinct from an engine timeout after dispatch", async (t) => {
  const previous = { ...process.env };
  t.after(() => {
    for (const k of ["FIRST_LLM_OPERATOR_TOKEN", "FIRST_LLM_WEB_HOST", "FIRST_LLM_DEVICE_CHECK"]) {
      if (previous[k] === undefined) delete process.env[k];
      else process.env[k] = previous[k];
    }
  });
  delete process.env.FIRST_LLM_OPERATOR_TOKEN;
  process.env.FIRST_LLM_WEB_HOST = "127.0.0.1";
  process.env.FIRST_LLM_DEVICE_CHECK = "1";
  let calls = 0;
  let slow = true;
  const timeout = new DOMException("sensitive diagnostic", "TimeoutError");
  const handler = deviceLauncher(
    async () => {
      calls++;
      throw timeout;
    },
    clean,
    async (path, signal, model) => {
      if (slow) throw Object.assign(new Error("request aborted", { cause: timeout }), { name: "AbortError" });
      return testRead(path, signal, model);
    },
  );
  const catalog = await handler(trialRequest("catalog"));
  assert.equal(catalog.status, 504);
  assert.deepEqual(await catalog.json(), { reason: "timeout" });
  assert.equal(calls, 0);
  slow = false;
  const { options } = await (await handler(trialRequest("catalog"))).json();
  const { ticket } = await (await handler(trialRequest("prepare", "", selection(options[0].id)))).json();
  const uncertain = await handler(trialRequest("start", ticket));
  assert.equal(uncertain.status, 504);
  assert.deepEqual(await uncertain.json(), { reason: "timeout" });
  assert.deepEqual(await (await handler(trialRequest("start", ticket))).json(), { reason: "expired" });
  assert.equal(calls, 1);
});
