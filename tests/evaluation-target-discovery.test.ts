import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

test("overlapping catalog reads share a probe, unchanged responses skip the disk write, and invalid responses preserve models", async t => {
  const dir = mkdtempSync(path.join(tmpdir(), "catalog-audit-"));
  const previous = process.env.LOCAL_AGENT_DATA_DIR;
  process.env.LOCAL_AGENT_DATA_DIR = dir;
  t.after(() => {
    if (previous === undefined) delete process.env.LOCAL_AGENT_DATA_DIR;
    else process.env.LOCAL_AGENT_DATA_DIR = previous;
    rmSync(dir, { recursive: true, force: true });
  });

  const { syncDiscoveredLocalTargetsFromGateway: scan } = await import("@/lib/agent/server-targets");
  let makeReply = () => Response.json({ data: [{id: "installed-moe-Q5"}] });
  let requests = 0;
  t.mock.method(globalThis, "fetch", async () => { requests++; return makeReply(); });

  const group = await Promise.all(Array.from({length: 8}, () => scan()));
  assert.equal(requests, 1);
  const id = group[0].find(target => target.modelDefault === "installed-moe-Q5")!.id;
  assert.ok(group.every(targets => targets.some(target => target.id === id)));
  const file = path.join(dir, "discovered-local-targets.json");
  const modified = statSync(file, { bigint: true }).mtimeNs;
  await scan();
  assert.equal(statSync(file, { bigint: true }).mtimeNs, modified);
  assert.equal(existsSync(file + ".bak"), false);

  for (const payload of [{}, { data: [{id: ""}] }, { data: [{id: "duplicated"}, {id: "duplicated"}] }]) {
    makeReply = () => Response.json(payload);
    assert.ok((await scan()).some(target => target.id === id));
    assert.equal(statSync(file, { bigint: true }).mtimeNs, modified);
  }

  let cancelled = false;
  makeReply = () => new Response(new ReadableStream({
    start(controller) { controller.enqueue(new TextEncoder().encode('{"data":')); },
    cancel() { cancelled = true; },
  }));
  assert.ok((await scan()).some(target => target.id === id));
  assert.equal(cancelled, true);

  makeReply = () => Response.json({ data: [{id: "user-endpoint-demo"}] });
  const renewed = await scan();
  assert.ok(!renewed.some(target => target.id === id));
  assert.ok(renewed.some(target => target.id === "gateway-user-endpoint-demo" && target.modelDefault === "user-endpoint-demo"));

  const gemmaId = "local-gemma-4-e4b-it-qat-4bit";
  makeReply = () => Response.json({ data: [{
    id: gemmaId, repo_id: "mlx-community/gemma-4-E4B-it-qat-4bit", source_kind: "lm-studio",
  }] });
  const gemma = (await scan()).find(target => target.id === gemmaId);
  assert.equal(gemma?.modelDefault, gemmaId);
  assert.equal(gemma?.label, "Local Gemma 4 E4B IT QAT 4-bit");
  assert.equal(gemma?.parameterScale, "E4B");
  assert.equal(gemma?.quantizationLabel, "4-bit · QAT");
});
