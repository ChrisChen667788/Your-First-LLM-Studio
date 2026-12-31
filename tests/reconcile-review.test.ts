import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeMaterial, guardFile } from "@/features/benchmark/reconcile-read";
import { locate, reconcile } from "@/features/benchmark/reconcile-review";
import { share, verifyExample, checkedDownload } from "@/features/benchmark/reconcile-sample";
import { mapTable, suggestMapping } from "@/features/benchmark/reconcile-table";
import { walkthrough } from "@/features/benchmark/reconcile-example";
import type { Material } from "@/features/benchmark/reconcile-types";

function parse(raw: string) {
  const v = decodeMaterial(raw);
  if (v.data) return v.data;
  if (!v.table || !v.kind) throw Error("not raw");
  return mapTable(v.table, suggestMapping(v.table, v.kind)).material;
}
function review(parts: Material[], key = "1:0") {
  return reconcile(locate(parts.map((data, i) => ({ id: i + 1, data }))), key)!;
}
const [chat, host, query] = walkthrough.map(parse);
test("01–05 · original positions, dispatch and qualified totals retract with evidence", () => {
  const start = review([chat]);
  assert.deepEqual(start.counts, {
    proposals: 2,
    dispatched: undefined,
    seen: undefined,
    committed: undefined,
    active: undefined,
  });
  assert.equal(start.gap, "needHost");
  assert.deepEqual(
    start.linked.map((r) => r.line),
    [9, 17],
  );
  assert.equal(review([chat, host]).gap, "needQuery");
  const done = review([chat, host, query]);
  assert.equal(done.gap, "covered");
  assert.equal(done.manual, true);
  assert.deepEqual(done.counts, { proposals: 2, dispatched: 1, seen: 1, committed: 1, active: 1 });
  assert.equal(review([chat, host]).counts.active, undefined);
  assert.equal(review([query, host, chat]).counts.active, 1);
  assert.equal(review([query, chat]).gap, "needHost");
});
test("03 · same tool and identical arguments are not a join key", () => {
  const separate = parse(walkthrough[0].replace('"operationId": "op-01",', ""));
  assert.equal(review([separate, host, query], "1:1").linked.length, 1);
  assert.equal(review([separate, host, query]).counts.proposals, 1);
  assert.equal(review([separate, host, query]).counts.active, 1);
});
test("13,46 · do not silently combine service or request collisions", () => {
  const wrong = parse(walkthrough[1].replace("shop", "bank"));
  assert.equal(review([chat, host, wrong, query]).gap, "conflict");
  assert.equal(review([chat, wrong, query]).counts.committed, undefined);
  assert.equal(review([chat, parse(walkthrough[0].replace("req-01", "req-02"))]).gap, "conflict");
});
test("17–20 · repeated exports, reversed status, simultaneous disputes, gaps", () => {
  assert.deepEqual(review([chat, chat, host, host, query, query]).counts, review([chat, host, query]).counts);
  const reversal = walkthrough[2].replace("committed", "reversed");
  assert.equal(review([host, query, parse(reversal)]).gap, "conflict");
  assert.equal(review([host, parse(reversal.replace("01-02", "02-02")), query]).counts.active, 0);
  assert.equal(review([host, parse(walkthrough[2].replace("true", "false"))]).counts.active, undefined);
  assert.equal(review([host, parse(walkthrough[2].replace("00Z", "00"))]).gap, "coverage");
});
test("26–35 · incomplete spans and repeats cannot override host outcomes", () => {
  const trace: Material = {
    kind: "otlp",
    rows: [{ line: 1, stage: "trace", callId: "001", tool: "submit", service: "shop", partial: true }],
  };
  const r = review([chat, host, query, trace]);
  assert.equal(r.linked.length, 5);
  assert.equal(r.counts.active, 1);
  assert.equal(review([chat, chat, host, query, trace]).counts.active, 1);
  const trials: Material = {
    kind: "promptfoo",
    rows: [1, 2].map((repeatIndex) => ({ ...chat.rows[0], testIndex: 1, repeatIndex })),
  };
  assert.equal(review([trials, trace]).counts.proposals, 1);
  const fake: Material = { kind: "promptfoo", rows: [{ ...chat.rows[0], origin: "mock", passed: true }] };
  assert.equal(review([fake, host, query]).gap, "simulated");
  assert.equal(review([fake, host, query]).counts.active, undefined);
});
test("36–40 · disclosure is bounded and unlinkable across batches, sample is not an execution", async () => {
  const report = review([chat, host, query]);
  const raw = share(report),
    next = share(report);
  assert.notEqual(raw, next);
  const sample = verifyExample(raw);
  assert.equal(sample.rows[0].ref, sample.rows[1].ref);
  assert.doesNotMatch(raw, /submit|operationId|send-01|shop|op-01|req-01|2026-/);
  assert.equal(await checkedDownload(raw), raw);
  assert.deepEqual(decodeMaterial(raw), { example: sample });
  for (const bad of [
    raw.replace("proposal", "=cmd"),
    raw.replace("{", '{"extra":"/Users/x",'),
    raw.replace("group", "source"),
    raw + " ",
    raw.replace("proposal", "unknown/path"),
  ]) {
    await assert.rejects(checkedDownload(bad));
    assert.throws(() => decodeMaterial(bad));
  }
});
test("45–46 · reject executable selections, duplicate keys, binary data and oversized records", () => {
  for (const name of ["replay.sh", "replay.json.cmd", "tool.command"])
    assert.throws(() => guardFile({ name, size: 1 }));
  assert.throws(() => guardFile({ name: "log.json", size: 3 * 1024 * 1024 }));
  for (const raw of [
    "#! /bin/sh\ncurl http://example.invalid",
    "\x00",
    '{"event":"dispatch","event":"returned"}',
    "x".repeat(262145),
    "行".repeat(100000),
    "x\n".repeat(8193),
  ])
    assert.throws(() => decodeMaterial(raw));
});
test("48 · file proof requires matching content and path, cannot count commitments", () => {
  const sha = "a".repeat(64),
    path = "test/file";
  const receipt = parse(
    JSON.stringify({
      path,
      status: "written",
      verified: true,
      destination: "workspace",
      operationId: "o",
      afterHash: sha,
    }),
  );
  const row = (path: string, sha: string) => parse(JSON.stringify({ path, sha, bytes: 23 }));
  assert.equal(review([receipt, row(path, sha)]).gap, "disk");
  assert.equal(review([row(path, sha), receipt]).counts.seen, 1);
  assert.equal(review([row(path, sha), receipt]).counts.committed, undefined);
  assert.equal(review([receipt, row("other", sha)]).gap, "needQuery");
  assert.equal(review([receipt, row(path, "b".repeat(64))]).gap, "needQuery");
});
