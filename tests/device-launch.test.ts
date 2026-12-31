import { selection, testRead } from "./fixtures/trial-api";
import assert from "node:assert/strict";
import test from "node:test";
import { deviceLauncher } from "@/features/benchmark/device-launch";
import { check } from "../scripts/local-device-check.mjs";
import { parseDeviceReceipt } from "@/features/benchmark/device-receipt";

test("local device launch is opt-in, requires same-origin confirmation and consumes its ticket once", async (t) => {
  const names = ["FIRST_LLM_WEB_HOST", "FIRST_LLM_DEVICE_CHECK", "FIRST_LLM_OPERATOR_TOKEN"];
  const original = names.map((name) => process.env[name]);
  t.after(() =>
    names.forEach((name, i) => {
      if (original[i] === undefined) delete process.env[name];
      else process.env[name] = original[i];
    }),
  );
  delete process.env.FIRST_LLM_OPERATOR_TOKEN;
  delete process.env.FIRST_LLM_DEVICE_CHECK;
  process.env.FIRST_LLM_WEB_HOST = "127.0.0.1";
  let calls = 0;
  let warning = false;
  const press = () => ({ sensor: "darwin-vm", level: warning ? "warning" : "normal" }) as const;
  let entered!: () => void;
  const started = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const draining = Promise.withResolvers<void>();
  const settled = Promise.withResolvers<void>();
  const handler = deviceLauncher(
    async (cfg, signal) => {
      calls++;
      entered();
      assert.equal(cfg.endpoint.href, "http://127.0.0.1:11434/api/chat");
      assert.equal(cfg.model, "qwen3.5:0.8b");
      assert.equal(cfg.requireLocalGuard, true);
      assert.equal(cfg.local, true);
      assert.equal(cfg.verifyArtifact, true);
      assert.equal(cfg.recipe.id, "zh-receipt-amount-mixed.v1");
      assert.equal(cfg.recipe.requests, 4);
      assert.deepEqual(cfg.recipe.levels, [1]);
      assert.ok(signal);
      if (!signal.aborted)
        await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true }));
      draining.resolve();
      await settled.promise;
      return check(cfg, signal, press);
    },
    press,
    testRead,
  );
  const host = "127.0.0.1:3456";
  const request = (action: string, id = "", headers: Record<string, string> = {}, body?: string) =>
    handler(
      new Request("http://" + host + "/api/benchmarks/device-check", {
        method: "POST",
        body,
        headers: {
          host,
          origin: "http://" + host,
          "sec-fetch-site": "same-origin",
          "x-studio-lab": "device-check",
          "x-device-action": action,
          "x-device-protocol": "2",
          "x-device-ticket": id,
          "x-device-confirm": "local-ollama",
          ...headers,
        },
      }),
    );
  assert.equal((await request("available")).status, 403);
  process.env.FIRST_LLM_DEVICE_CHECK = "1";
  assert.equal((await request("available")).status, 200);
  const invalid: Record<string, string>[] = [
    { "x-forwarded-for": "192.0.2.10" },
    { "x-forwarded-host": "remote.test" },
    { origin: "https://remote.test" },
    { "sec-fetch-site": "cross-site" },
    { host: "remote.test" },
  ];
  for (const headers of invalid) {
    assert.equal((await request("prepare", "", headers)).status, 403);
  }
  assert.equal((await request("prepare", "", {}, "{}")).status, 403);
  process.env.FIRST_LLM_OPERATOR_TOKEN = "fixture";
  assert.equal((await request("prepare")).status, 403);
  delete process.env.FIRST_LLM_OPERATOR_TOKEN;
  assert.equal((await request("prepare")).status, 400);
  assert.equal((await request("prepare", "", { "x-device-protocol": "" })).status, 409);
  const ticket = async () => {
    const { options } = await (await request("catalog")).json();
    return (await (await request("prepare", "", selection(options[0].id))).json()).ticket as string;
  };
  const a = await ticket();
  assert.equal((await request("start", a, { "x-device-confirm": "" })).status, 400);
  warning = true;
  assert.equal((await request("start", a)).status, 412);
  warning = false;
  assert.equal((await request("start", a)).status, 409);
  assert.equal(calls, 0);
  const b = await ticket();
  const running = request("start", b);
  await started;
  assert.equal((await request("start", b)).status, 409);
  assert.equal((await request("catalog")).status, 409);
  assert.deepEqual(await (await request("stop", b)).json(), { requested: true });
  await draining.promise;
  // The acknowledgement must not allow a second trial before the original settles.
  assert.deepEqual(await (await request("catalog")).json(), { reason: "busy" });
  assert.equal((await request("stop", b)).status, 200);
  settled.resolve();
  const response = await running;
  assert.equal(response.status, 200);
  const receipt = await parseDeviceReceipt(new File([await response.blob()], "controlled.json"));
  assert.equal(receipt.stopped, "cancelled");
  assert.equal(receipt.stages.length, 0);
  assert.equal((await request("catalog")).status, 200);
  assert.equal((await request("start", b)).status, 409);
  assert.equal(calls, 1);
});
